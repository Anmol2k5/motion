#!/usr/bin/env python3
"""Build a Win32 StateMotion setup launcher against the exact verified package.

Requires Windows x64 VS Developer Command Prompt on the maintainer machine;
customers need only the signed StateMotion-Setup.exe.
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
           'struct FilePin { const wchar_t* name; const wchar_t* sha256; unsigned short resource; };',
           'inline constexpr FilePin files[] = {']
    names = {'release.json','SHA256SUMS.txt',*release.ARTIFACT_FILES.values()}
    if not set(snapshot) <= names:
        raise ValueError('Unexpected setup file')
    for resource,(name,data) in enumerate(sorted(snapshot.items()),101):
        lines.append(f'    {{ L"{name}", L"{release.sha(data)}", {resource} }},')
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
              f'inline constexpr bool qa2602 = {str(manifest.get("panelProfile") == "internal-2602").lower()};',
              f'inline constexpr bool hostValidation = {str(host).lower()};',
              f'inline constexpr bool commercialProfile = {str(manifest["licenseProfile"] == "commercial").lower()};','}']
    return ('\n'.join(lines)+'\n').encode('ascii')


def resource_script(snapshot):
    # The same sorted inventory defines the compiled pins and RCDATA IDs.
    if not set(snapshot) <= {'release.json','SHA256SUMS.txt',*release.ARTIFACT_FILES.values()}:
        raise ValueError('Unexpected setup file')
    return ''.join(f'{i} RCDATA "{name}"\n' for i,name in enumerate(sorted(snapshot),101)).encode('ascii')


def verify_embedded(target, snapshot):
    """Read back every linked resource without running the EXE."""
    import ctypes as c
    api = c.WinDLL('kernel32', use_last_error=True)
    ptr = c.c_void_p
    def function(name, result, *args):
        fn = getattr(api,name)
        fn.restype, fn.argtypes = result, args
        return fn
    load = function('LoadLibraryExW',ptr,c.c_wchar_p,ptr,c.c_uint)
    find = function('FindResourceW',ptr,ptr,ptr,ptr)
    size = function('SizeofResource',c.c_uint,ptr,ptr)
    read = function('LoadResource',ptr,ptr,ptr)
    lock = function('LockResource',ptr,ptr)
    free = function('FreeLibrary',c.c_int,ptr)
    module = load(str(target),None,0x02)  # LOAD_LIBRARY_AS_DATAFILE
    if not module:
        raise c.WinError(c.get_last_error())
    try:
        for i,(name,data) in enumerate(sorted(snapshot.items()),101):
            entry = find(module,i,10)  # RT_RCDATA
            handle = read(module,entry) if entry else None
            address = lock(handle) if handle else None
            if not address or size(module,entry)!=len(data) or c.string_at(address,len(data))!=data:
                raise ValueError(f'Embedded setup resource mismatch for {name}')
    finally:
        free(module)


def build(directory, expected, output, allow_host_validation=False):
    if os.name != 'nt':
        raise ValueError('Native setup EXE compilation requires Windows x64 Visual Studio developer tools')
    source_info, _ = release.source(release.ROOT)
    manifest,snapshot = package_snapshot(directory,expected,allow_host_validation)
    if manifest['source'] != source_info:
        raise ValueError('Setup and release package source commits must match')
    compiler=shutil.which('cl.exe')
    rc=shutil.which('rc.exe')
    if compiler is None or rc is None:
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
            (work/'payload.rc').write_bytes(resource_script(snapshot))
            subprocess.run([rc,'/nologo','/fo',str(work/'payload.res'),str(work/'payload.rc')],
                           cwd=payload,check=True,timeout=180,stdout=sys.stderr)
            target=staging/'StateMotion-Setup.exe'
            command=[compiler,'/nologo','/std:c++17','/EHsc','/W4','/MT','/O2','/guard:cf','/DUNICODE','/D_UNICODE',
                     f'/I{work}',str(SOURCE),'payload.res',f'/Fe:{target}','/link','/SUBSYSTEM:WINDOWS','/MACHINE:X64','/DYNAMICBASE','/NXCOMPAT','/guard:cf']
            subprocess.run(command,cwd=work,check=True,timeout=180,stdout=sys.stderr)
            verify_embedded(target,snapshot)
            shutil.rmtree(payload)
            binary=release.read_file(target,release.MAX_ARCHIVE + 16*1024*1024); _, signed=release.pe_image(binary,'exe')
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
