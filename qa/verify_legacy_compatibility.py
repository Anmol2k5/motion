#!/usr/bin/env python3
"""Compatibility freeze for the 72 persisted Rev6 parameters and 105 original presets.

Checks semantic JSON (not whitespace), permits append-only additions and expanded UI
capabilities, but never mistakes source consistency for a Premiere host save/reopen
test. This fixture captures the owner-published 2e17db7 baseline and is intentionally
independent of the regeneratable current schema and generated bindings.
"""
import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LEGACY = Path(__file__).with_name("legacy-contract-v6.json")
MATCH_NAME = "AE.io.github.anmol2k5.statemotion.effect"
PANEL_ID = "io.github.anmol2k5.statemotion.panel"
PERM_FIELDS = (
    "logicalId", "diskId", "wireName", "nativeType", "default", "introducedInSchema",
    "timeVariance", "serialization", "fingerprint", "stateOwnership",
    "canonical", "oldProjectDefault", "enumRef",
)


def digest(obj):
    return hashlib.sha256(json.dumps(
        obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False,
        allow_nan=False,
    ).encode("utf-8")).hexdigest()


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate JSON key: {key}")
        result[key] = value
    return result


def load(path):
    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_object)


def verify(contract, presets, manifest, pipl, legacy):
    errors = []
    old_params = legacy["parameters"]
    new_params = contract["parameters"]
    if contract["schemaVersion"] != legacy["schemaVersion"]:
        errors.append("Legacy schema changed: migration proof required")
    if contract["bindingRevision"] < legacy["bindingRevision"]:
        errors.append("Binding revision regressed")
    if len(new_params) < len(old_params):
        errors.append("Existing parameter count shrank")
    if len(new_params) > len(old_params) and contract["bindingRevision"] <= legacy["bindingRevision"]:
        errors.append("Appended parameters require a new binding revision")
    for field in ("diskId", "logicalId", "wireName"):
        values = [p[field] for p in new_params]
        if len(set(values)) != len(values):
            errors.append(f"Duplicate parameter {field}")
    for index, (old, current) in enumerate(zip(old_params, new_params)):
        # The panel writes by runtime binding index; preserving persisted disk
        # IDs alone is insufficient if registration order or native units shift.
        if {k: v for k, v in current.items() if k in PERM_FIELDS} != old:
            errors.append(f"Legacy parameter {index} changed: {old['logicalId']}")
    for enum, values in legacy["enumValues"].items():
        if contract["enums"].get(enum, {}).get("values", [])[:len(values)] != values:
            errors.append(f"Legacy enum identity/order changed: {enum}")
        actual = contract["enums"].get(enum, {}).get("values", [])
        for field in ("name", "value"):
            if len({p[field] for p in actual}) != len(actual):
                errors.append(f"Duplicate enum {enum} {field}")
    if manifest.get("id") != PANEL_ID:
        errors.append("Permanent panel ID changed")
    if f'"{MATCH_NAME}"' not in pipl:
        errors.append("Permanent native effect match name changed")
    for preset_id, expected in legacy["presets"].items():
        if preset_id not in presets:
            errors.append(f"Original preset missing: {preset_id}")
        elif digest(presets[preset_id]) != expected:
            errors.append(f"Original preset changed: {preset_id}")
    actual_ids = [p["presetId"] for p in presets.values()]
    if len(set(actual_ids)) != len(actual_ids):
        errors.append("Duplicate preset IDs")
    return errors


def verify_root(root=ROOT, fixture=LEGACY):
    legacy = load(fixture)
    contract = load(root / "shared/schema/parameter-contract.json")
    presets = {f.stem: load(f) for f in
               (root / "src/statemotion/panel/presets/bundled").glob("*.stmpreset")}
    manifest = load(root / "src/statemotion/panel/manifest.json")
    pipl = (root / "src/statemotion/adobe/statemotion_effect.r").read_text()
    failures = verify(contract, presets, manifest, pipl, legacy)
    return {
        "check": "legacy-source-compatibility",
        "scope": "SOURCE_ONLY_NOT_ADOBE_HOST_VERIFICATION",
        "baseline": legacy["sourceCommit"],
        "legacyParameters": len(legacy["parameters"]),
        "currentParameters": len(contract["parameters"]),
        "legacyPresets": len(legacy["presets"]),
        "currentPresets": len(presets),
        "status": "FAIL" if failures else "PASS",
        "failures": failures,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    args = parser.parse_args()
    result = verify_root(args.root)
    print(json.dumps(result, indent=2))
    raise SystemExit(result["status"] != "PASS")
