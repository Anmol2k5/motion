"""Check that a staged signed addon is exactly the rebuilt x64 DLL plus signing.

No signing operation, key access, certificate purchase or host installation.
Uses the existing reviewed release PE parser and actual Windows trust check.
"""
from pathlib import Path
import hashlib
import json
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "distribution"))
from release import pe_image, verify_authenticode  # noqa: E402


def validate(original: bytes, signed: bytes) -> None:
    original_image, original_has_cert = pe_image(original, "dll")
    signed_image, signed_has_cert = pe_image(signed, "dll")
    if original_has_cert or not signed_has_cert or not (
        signed_image == original_image
        or signed_image == original_image + b"\0" * ((-len(original_image)) % 8)
    ):
        raise ValueError("Signed addon differs from original build beyond Authenticode metadata")


def main() -> None:
    if len(sys.argv) != 4:
        raise ValueError("Usage: verify-addon-signature.py original signed trusted-publisher-thumbprint")
    original, signed = (Path(name).resolve(strict=True) for name in sys.argv[1:3])
    trusted = sys.argv[3]
    if not original.is_file() or not signed.is_file():
        raise ValueError("Expected two regular addon files")
    a, b = original.read_bytes(), signed.read_bytes()
    validate(a, b)
    # Windows trust provider recognizes the standard PE DLL extension; the
    # UXP package extension is .uxpaddon. Check an exact private copy.
    with TemporaryDirectory(prefix="statemotion-addon-signature-") as tmp:
        check_file = Path(tmp) / "statemotion-license.dll"
        check_file.write_bytes(b)
        verify_authenticode(check_file, trusted)
    if original.read_bytes() != a or signed.read_bytes() != b:
        raise ValueError("Addon changed during signature verification")
    print(json.dumps({
        "originalSha256": hashlib.sha256(a).hexdigest(),
        "signedSha256": hashlib.sha256(b).hexdigest(),
        "publisherThumbprint": trusted,
        "authenticode": "Valid"
    }))


if __name__ == "__main__":
    main()
