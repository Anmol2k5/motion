#!/usr/bin/env python3
"""Build a Win32 StateMotion setup launcher against the exact verified package.

Requires Windows x64 VS Developer Command Prompt on the maintainer machine;
customers need only the resulting native EXE and sibling release/ directory.
No signing, publishing, host installation or private credential access occurs.
"""
from __future__ import annotations

import argparse
from pathlib import Path
import os
import shutil
import subprocess
import tempfile
import sys

import release
import update_catalog

SOURCE = Path(__file__).with_name('StateMotionSetup.cpp')


def package_snapshot(directory, expected, allow_host_validation=False):
    manifest = release.verify_directory(directory,expected)
    if manifest['channel'] != 'commercial' and not allow_host_validation:
        raise ValueError('Host-validation setup requires explicit --allow-host-validation')
    required = update_catalog.release_inventory(manifest)
    if directory.is_symlink() or set(p.name for p in directory.iterdir()) != required:
        raise ValueError('Setup package must contain exactly the verified inventory')
    snapshot = {name:release.read_file(directory/name,release.MAX_ARCHIVE) for name in required}
    if release.sha(snapshot['release.json']) != expected:
        raise ValueError('Release metadata changed during preparation')
    release.verify_sums(snapshot['SHA256SUMS.txt'],manifest,snapshot['release.json'])
    for record in manifest['artifacts'].values():
        if release.artifact(snapshot[record['file']],record['file']) != record:
            raise ValueError('Release artifact changed during setup preparation')
    if sum(map(len,snapshot.values())) > release.MAX_ARCHIVE:
        raise ValueError('Setup payload exceeds limit')
    return manifest,snapshot


def pin_header(manifest, snapshot):
    lines=['#pragma once','// Generated from independently verified exact release inventory.','namespace setupPins {',
           'struct FilePin { const wchar_t* name; const wchar_t* sha256; };',
           'inline constexpr FilePin files[] = {']
    names = {'release.json','SHA256SUMS.txt',*release.ARTIFACT_FILES.values()}
    if not set(snapshot) <= names:
        raise ValueError('Unexpected setup file')
    for name,data in sorted(snapshot.items()):
        lines.append(f'    {{ L"{name}", L"{release.sha(data)}" }},')
    publisher=manifest.get('publisherThumbprint')
    host=manifest['channel']=='host-validation'
    if publisher is None and host:
        # Placeholder is only a distinct unsigned host-validation sentinel: the
        # script requires valid syntax, but verifies publisher trust only if
        # the pinned manifest actually declares a publisher. Never commercial.
        publisher='0'*40
    if not isinstance(publisher,str) or not release.THUMBPRINT.fullmatch(publisher):
        raise ValueError('Invalid setup publisher pin')
    if not host and publisher=='0'*40:
        raise ValueError('Unsigned commercial installer is prohibited')
    lines += ['};',f'inline constexpr wchar_t manifestSha256[] = L"{release.sha(snapshot["release.json"])}";',
              f'inline constexpr wchar_t publisherThumbprint[] = L"{publisher}";',
              f'inline constexpr bool hostValidation = {str(host).lower()};',
              f'inline constexpr bool commercialProfile = {str(manifest["licenseProfile"] == "commercial").lower()};','}']
    return ('\n'.join(lines)+'\n').encode('ascii')


def build(directory, expected, output, allow_host_validation=False):
    if os.name != 'nt':
        raise ValueError('Native setup EXE compilation requires Windows x64 Visual Studio developer tools')
    source_info, _ = release.source(release.ROOT)
    manifest,snapshot = package_snapshot(directory,expected,allow_host_validation)
    if manifest['source'] != source_info:
        raise ValueError('Setup and release package source commits must match')
    compiler=shutil.which('cl.exe')
    if compiler is None:
        raise ValueError('Use the authorized x64 Native Tools Command Prompt for Visual Studio 2022')
    output=output.resolve()
    if output.exists() or output.is_symlink():
        raise ValueError('Choose a new setup output directory')
    output.parent.mkdir(parents=True,exist_ok=True)
    staging=Path(tempfile.mkdtemp(prefix='.statemotion-setup-',dir=output.parent))
    try:
        payload=staging/'release';payload.mkdir()
        for name,data in snapshot.items(): (payload/name).write_bytes(data)
        if manifest.get('publisherThumbprint'):
            for name in ('installer','native','activation'):
                if name in manifest['artifacts']:
                    release.verify_authenticode(payload/manifest['artifacts'][name]['file'],manifest['publisherThumbprint'])
            if manifest.get('panelProfile')=='hybrid':
                release.verify_embedded_authenticode(release.safe_zip(snapshot['StateMotion.ccx'])[release.HYBRID_ADDON],manifest['publisherThumbprint'])
        for name,data in snapshot.items():
            if release.read_file(payload/name,release.MAX_ARCHIVE) != data:
                raise ValueError('Staged release changed')
        with tempfile.TemporaryDirectory(prefix='statemotion-setup-compile-') as tmp:
            work=Path(tmp)
            header=pin_header(manifest,snapshot);(work/'setup-package-pins.hpp').write_bytes(header)
            target=staging/'StateMotionSetup.exe'
            command=[compiler,'/nologo','/std:c++17','/EHsc','/W4','/MT','/O2','/guard:cf','/DUNICODE','/D_UNICODE',
                     f'/I{work}',str(SOURCE),f'/Fe:{target}','/link','/SUBSYSTEM:WINDOWS','/MACHINE:X64','/DYNAMICBASE','/NXCOMPAT','/guard:cf']
            subprocess.run(command,cwd=work,check=True,timeout=180,stdout=sys.stderr)
            binary=release.read_file(target); _, signed=release.pe_image(binary,'exe')
            if signed: raise ValueError('Unexpected embedded signature on locally compiled setup')
            imports=release.require_resolvable_imports(binary,'exe')
            (staging/'SETUP-BUILD-INFO.json').write_bytes(release.json_bytes({'source':source_info,'hostValidation':manifest['channel']=='host-validation',
                'manifestSha256':expected,'setupSha256':release.sha(binary),'setupBytes':len(binary),'imports':imports,
                'pinHeaderSha256':release.sha(header),'authenticode':'UNSIGNED_INTERNAL_BUILD','hostInstallerTest':'NOT_YET_TESTED'}))
        if output.exists() or output.is_symlink(): raise ValueError('Output path now exists; refusing replacement')
        staging.rename(output)
    finally:
        if staging.exists(): shutil.rmtree(staging)
    return {'output':str(output),'sha256':release.sha(binary),'hostInstallerTest':'NOT_YET_TESTED','signing':'UNSIGNED_INTERNAL_BUILD'}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--directory',type=Path,required=True);p.add_argument('--trusted-manifest-sha256',required=True)
    p.add_argument('--output',type=Path,required=True);p.add_argument('--allow-host-validation',action='store_true')
    args=p.parse_args()
    try: sys.stdout.buffer.write(release.json_bytes(build(args.directory,args.trusted_manifest_sha256,args.output,args.allow_host_validation)))
    except (ValueError,OSError,TypeError,subprocess.SubprocessError) as e: p.exit(1,f'Setup build failed: {e}\n')

if __name__=='__main__':main()
