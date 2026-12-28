#!/usr/bin/env python3
"""Offline StateMotion release/update catalog and deterministic payload archive.

No network access, update installation, embedded private key or implicit trust in
package-provided metadata. OpenSSL 3 Ed25519 verifies exact canonical catalog
bytes against an independently provisioned public-key fingerprint. Sign using
an externally controlled signing process; this tool never reads a private key.
"""
from __future__ import annotations

import argparse
from pathlib import Path
import hashlib
import io
import re
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlsplit
import zipfile

import release

CATALOG_LIMIT = 64 * 1024
MAX_AGE = 31 * 86400
CHANNELS = ('stable', 'beta')
RECORD_FIELDS = {'schemaVersion', 'product', 'target', 'channel', 'version',
                 'issuedAt', 'expiresAt', 'archiveUrl', 'archiveBytes',
                 'archiveSha256', 'manifestSha256', 'publisherThumbprint'}


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def release_inventory(manifest):
    return {'release.json', 'SHA256SUMS.txt', *(v['file'] for v in manifest['artifacts'].values())}


def expected_sums(manifest, manifest_bytes):
    return release.manifest_sums(manifest, manifest_bytes)


def archive_release(directory: Path, manifest_digest: str, output: Path):
    """Build a repeatable ZIP from the exact reviewed package, without extras."""
    manifest = release.verify_directory(directory, manifest_digest)
    expected = release_inventory(manifest)
    if directory.is_symlink() or set(p.name for p in directory.iterdir()) != expected:
        raise ValueError('Release directory contains extra/missing files or is a link')
    entries = {name: release.read_file(directory / name, release.MAX_ARCHIVE)
               for name in expected}
    if sha(entries['release.json']) != manifest_digest:
        raise ValueError('Manifest changed during archive preparation')
    release.verify_sums(entries['SHA256SUMS.txt'],manifest,entries['release.json'])
    for record in manifest['artifacts'].values():
        if release.artifact(entries[record['file']], record['file']) != record:
            raise ValueError('Artifact changed during archive preparation')
    if sum(map(len, entries.values())) > release.MAX_ARCHIVE:
        raise ValueError('Release exceeds archive safety limit')
    # Stable timestamp, permissions, path order and no implicit ZIP compression
    # variance between zlib/OS versions. No overwrite of another artifact.
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_STORED) as z:
        for name in sorted(entries):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, entries[name])
    data = out.getvalue()
    if len(data) > release.MAX_ARCHIVE:
        raise ValueError('ZIP exceeds archive safety limit')
    verified = release.safe_zip(data)
    if verified != entries:
        raise ValueError('Generated archive does not match release inventory')
    with output.open('xb') as f:
        f.write(data)
    return {'bytes': len(data), 'sha256': sha(data), 'manifestSha256': manifest_digest}


def validate_url(value):
    if not isinstance(value, str) or not value.isascii() or len(value) > 2048 or any(ord(c) <= 32 for c in value) or '\\' in value:
        raise ValueError('Invalid artifact URL')
    url = urlsplit(value)
    if url.scheme != 'https' or not url.hostname or url.username or url.password or url.fragment or url.query or url.port not in (None, 443):
        raise ValueError('Artifact URL must be static HTTPS without credentials, query or fragment')
    if not url.path.startswith('/') or not url.path.lower().endswith('.zip'):
        raise ValueError('Artifact URL must identify a ZIP')
    return value


def check_record(data, now, channel):
    rec = release.load_json(data)
    if not isinstance(rec, dict) or set(rec) != RECORD_FIELDS or release.json_bytes(rec) != data:
        raise ValueError('Catalog must use the exact canonical schema and encoding')
    if type(rec['schemaVersion']) is not int or rec['schemaVersion'] != 1 or rec['product'] != 'StateMotion' or rec['target'] != 'windows-x64':
        raise ValueError('Wrong update product or schema')
    if channel not in CHANNELS or rec['channel'] != channel:
        raise ValueError('Wrong update channel')
    if not isinstance(rec['version'], str) or not release.VERSION.fullmatch(rec['version']):
        raise ValueError('Invalid release version')
    issued, expires = rec['issuedAt'], rec['expiresAt']
    if type(issued) is not int or type(expires) is not int or not 0 < issued < expires or expires-issued > MAX_AGE:
        raise ValueError('Invalid catalog validity period')
    if not issued <= now < expires:
        raise ValueError('Catalog is not yet valid or has expired')
    if type(rec['archiveBytes']) is not int or not 0 < rec['archiveBytes'] <= release.MAX_ARCHIVE:
        raise ValueError('Invalid archive size')
    release.require_sha(rec['archiveSha256'], 'archive')
    release.require_sha(rec['manifestSha256'], 'release manifest')
    if not isinstance(rec['publisherThumbprint'], str) or not release.THUMBPRINT.fullmatch(rec['publisherThumbprint']):
        raise ValueError('Invalid publisher certificate fingerprint')
    validate_url(rec['archiveUrl'])
    return rec


def check_archive(data, rec):
    if len(data) != rec['archiveBytes'] or sha(data) != rec['archiveSha256']:
        raise ValueError('Artifact archive checksum/length mismatch')
    entries = release.safe_zip(data)
    manifest_bytes = entries.get('release.json', b'')
    if sha(manifest_bytes) != rec['manifestSha256']:
        raise ValueError('Archive manifest does not match signed catalog')
    manifest = release.load_json(manifest_bytes)
    if manifest.get('channel') != 'commercial' or manifest.get('version') != rec['version'] or manifest.get('publisherThumbprint') != rec['publisherThumbprint']:
        raise ValueError('Archive release does not match signed catalog commercial identity')
    if set(entries) != release_inventory(manifest):
        raise ValueError('Archive inventory differs from release manifest')
    release.verify_sums(entries['SHA256SUMS.txt'],manifest,manifest_bytes)
    # Reuse the real package reader against only the already validated regular
    # root names. Reject a supplied manifest mapping to paths outside this set.
    names = {'release.json', 'SHA256SUMS.txt', *release.ARTIFACT_FILES.values()}
    if not set(entries) <= names:
        raise ValueError('Unexpected archive entry')
    with tempfile.TemporaryDirectory(prefix='statemotion-verified-update-') as tmp:
        directory = Path(tmp)
        for name, payload in entries.items():
            (directory / name).write_bytes(payload)
        release.verify_directory(directory, rec['manifestSha256'])
    return manifest


def prepare_record(directory, expected, archive, url, channel, validity, output, now=None):
    now = int(time.time()) if now is None else now
    if type(validity) is not int or not 0 < validity <= MAX_AGE:
        raise ValueError('Invalid requested catalog validity')
    manifest = release.verify_directory(directory, expected)
    if manifest['channel'] != 'commercial':
        raise ValueError('Only verified commercial packages can be advertised in an update catalog')
    data = release.read_file(archive, release.MAX_ARCHIVE)
    rec = {'schemaVersion': 1, 'product': 'StateMotion', 'target': 'windows-x64',
           'channel': channel, 'version': manifest['version'], 'issuedAt': now,
           'expiresAt': now + validity, 'archiveUrl': validate_url(url), 'archiveBytes': len(data),
           'archiveSha256': sha(data), 'manifestSha256': expected,
           'publisherThumbprint': manifest['publisherThumbprint']}
    blob = release.json_bytes(rec)
    check_record(blob, now, channel)
    check_archive(data, rec)
    with output.open('xb') as f:
        f.write(blob)
    return {'catalogSha256': sha(blob), 'version': rec['version'], 'expiresAt': rec['expiresAt']}


def verify_catalog(catalog, signature, pubkey, pin, channel, installed, *, now=None, min_issued_at=0, last_catalog_sha256=None, archive=None, openssl='openssl'):
    if not release.VERSION.fullmatch(installed):
        raise ValueError('Installed version must be major.minor.patch')
    if type(min_issued_at) is not int or min_issued_at < 0:
        raise ValueError('Invalid replay floor')
    expected = release.require_sha(pin, 'trusted Ed25519 public key SPKI')
    blob = release.read_file(catalog, CATALOG_LIMIT)
    sig = release.read_file(signature, 65)
    if len(sig) != 64:
        raise ValueError('Invalid Ed25519 signature size')
    pem = release.read_file(pubkey, CATALOG_LIMIT)
    # Convert trusted key bytes to DER. Pin the canonical Ed25519 SubjectPublicKeyInfo
    # and check OID/length before use. Copy inputs to private temporary paths to
    # close races between pin verification, signature verification and parsing.
    with tempfile.TemporaryDirectory(prefix='statemotion-catalog-verification-') as tmp:
        tmp = Path(tmp)
        key_file, data_file, sig_file, der_file = (tmp / name for name in ('key.pem', 'catalog.json', 'catalog.sig', 'key.der'))
        key_file.write_bytes(pem); data_file.write_bytes(blob); sig_file.write_bytes(sig)
        subprocess.run([openssl, 'pkey', '-pubin', '-in', str(key_file), '-outform', 'DER', '-out', str(der_file)],
                       check=True, timeout=10, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        der = release.read_file(der_file, CATALOG_LIMIT)
        if len(der) != 44 or not der.startswith(bytes.fromhex('302a300506032b6570032100')) or sha(der) != expected:
            raise ValueError('Public key is not the independently trusted Ed25519 key')
        result = subprocess.run([openssl, 'pkeyutl', '-verify', '-pubin', '-inkey', str(der_file), '-keyform', 'DER',
                                 '-rawin', '-in', str(data_file), '-sigfile', str(sig_file)],
                                timeout=10, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if result.returncode:
            raise ValueError('Catalog signature verification failed')
    rec = check_record(blob, int(time.time()) if now is None else now, channel)
    if last_catalog_sha256 is not None:
        release.require_sha(last_catalog_sha256, 'last accepted catalog')
        if min_issued_at == 0:
            raise ValueError('Last accepted catalog digest requires a trusted issuance floor')
    if rec['issuedAt'] < min_issued_at or (rec['issuedAt'] == min_issued_at and last_catalog_sha256 is not None and sha(blob) != last_catalog_sha256):
        raise ValueError('Catalog replay or conflicting same-time issuance rejected by trusted replay floor')
    if archive is not None:
        check_archive(release.read_file(archive, release.MAX_ARCHIVE), rec)
    update = tuple(map(int, rec['version'].split('.'))) > tuple(map(int, installed.split('.')))
    return {'version': rec['version'], 'channel': rec['channel'], 'installed': installed,
            'updateAvailable': update, 'archiveVerified': archive is not None,
            'archiveUrl': rec['archiveUrl'], 'archiveBytes': rec['archiveBytes'],
            'archiveSha256': rec['archiveSha256'], 'manifestSha256': rec['manifestSha256'],
            'publisherThumbprint': rec['publisherThumbprint'], 'issuedAt': rec['issuedAt'], 'catalogSha256':sha(blob),
            'expiresAt': rec['expiresAt'], 'note': 'Signed offline catalog verified; no download or installation performed.'}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest='command', required=True)
    a = sub.add_parser('archive')
    a.add_argument('--directory', type=Path, required=True); a.add_argument('--trusted-manifest-sha256', required=True); a.add_argument('--output', type=Path, required=True)
    c = sub.add_parser('prepare-catalog')
    c.add_argument('--directory', type=Path, required=True); c.add_argument('--trusted-manifest-sha256', required=True); c.add_argument('--archive', type=Path, required=True)
    c.add_argument('--url', required=True); c.add_argument('--channel', choices=CHANNELS, required=True); c.add_argument('--validity-seconds', type=int, required=True); c.add_argument('--output', type=Path, required=True)
    v = sub.add_parser('verify-catalog')
    for flag in ('catalog','signature','public-key'): v.add_argument('--'+flag, type=Path, required=True)
    v.add_argument('--trusted-key-sha256', required=True); v.add_argument('--channel', choices=CHANNELS, required=True); v.add_argument('--installed-version', required=True)
    v.add_argument('--min-issued-at', type=int, default=0); v.add_argument('--last-catalog-sha256'); v.add_argument('--archive', type=Path)
    args = p.parse_args()
    try:
        if args.command == 'archive': result = archive_release(args.directory,args.trusted_manifest_sha256,args.output)
        elif args.command == 'prepare-catalog': result = prepare_record(args.directory,args.trusted_manifest_sha256,args.archive,args.url,args.channel,args.validity_seconds,args.output)
        else: result = verify_catalog(args.catalog,args.signature,args.public_key,args.trusted_key_sha256,args.channel,args.installed_version,min_issued_at=args.min_issued_at,last_catalog_sha256=args.last_catalog_sha256,archive=args.archive)
        sys.stdout.buffer.write(release.json_bytes(result))
    except (ValueError, OSError, TypeError, KeyError, subprocess.SubprocessError, zipfile.BadZipFile) as e:
        p.exit(1, f'Update verification failed: {e}\n')

if __name__ == '__main__': main()
