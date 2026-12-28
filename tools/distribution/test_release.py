"""Synthetic release-policy fixtures only; no Adobe/Windows execution.

Tests create deliberately non-loadable PE files and toy panel ZIPs in temp dirs.
They exercise actual release CLI validation, not native host certification.
"""
from __future__ import annotations
import argparse
import copy
import io
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest
import zipfile

import release
import update_catalog
import build_setup

ROOT = Path(__file__).resolve().parents[2]
CLI = Path(release.__file__)


class SetupResources(unittest.TestCase):
    def test_single_file_resource_mapping(self):
        snapshot={name:name.encode() for name in [*release.ARTIFACT_FILES.values(),'release.json','SHA256SUMS.txt']}
        manifest=dict(channel='commercial',licenseProfile='commercial',publisherThumbprint='A'*40)
        pins=build_setup.pin_header(manifest,snapshot).decode()
        script=build_setup.resource_script(snapshot).decode().splitlines()
        self.assertEqual(len(script),len(snapshot))
        for i,name in enumerate(sorted(snapshot),101):
            self.assertEqual(script[i-101],f'{i} RCDATA "{name}"')
            self.assertIn(f'L"{name}", L"{release.sha(snapshot[name])}", {i} }}',pins)
        self.assertEqual(build_setup.resource_script(snapshot),
                         build_setup.resource_script(dict(reversed(list(snapshot.items())))))

    def test_resource_paths_are_fixed(self):
        with self.assertRaises(ValueError):
            build_setup.resource_script({'../StateMotion.aex':b'bad'})


def fake_native():
    data = bytearray(513)  # misaligned to exercise Authenticode padding case
    data[:2] = b'MZ'
    struct.pack_into('<I',data,60,64)
    data[64:68] = b'PE\0\0'
    struct.pack_into('<HHIIIHH',data,68,0x8664,1,0,0,0,240,0x2002)
    start=88
    struct.pack_into('<H',data,start,0x20b)
    struct.pack_into('<I',data,start+108,16)
    section=start+240
    struct.pack_into('<II',data,section+16,8,512)
    # 513-byte initial file has 1 raw byte; correct declared bounds (one byte).
    struct.pack_into('<II',data,section+16,1,512)
    data[-1]=42
    return bytes(data)



def fake_imports(modules, *, kind='dll', delay_module=None):
    data=bytearray(fake_native())
    data.extend(b'\0'*767)
    start=88
    section=start+240
    struct.pack_into('<IIII',data,section+8,len(data)-512,0x1000,len(data)-512,512)
    if kind=='exe': struct.pack_into('<H',data,86,0x0002)
    descriptors=512
    names=800
    if modules:
        struct.pack_into('<II',data,start+112+8,0x1000,(len(modules)+1)*20)
        for i,module in enumerate(modules):
            name=module.encode()+b'\0'
            struct.pack_into('<I',data,descriptors+20*i+12,0x1000+names-512)
            data[names:names+len(name)]=name; names+=len(name)
    if delay_module:
        offset=680
        struct.pack_into('<II',data,start+112+13*8,0x1000+offset-512,64)
        name=delay_module.encode()+b'\0'
        struct.pack_into('<II',data,offset,1,0x1000+names-512)
        data[names:names+len(name)]=name
    return bytes(data)

def fake_addon():
    data=bytearray(fake_imports(['KERNEL32.dll','CRYPT32.dll']))
    start=88; directory=900; names=960; symbol=1000
    struct.pack_into('<II',data,start+112,0x1000+directory-512,120)
    struct.pack_into('<IIIII',data,directory+20,1,1,0x1000+950-512,0x1000+names-512,0x1000+970-512)
    struct.pack_into('<I',data,names,0x1000+symbol-512)
    data[symbol:symbol+len(b'UXPAddonInit\0')]=b'UXPAddonInit\0'
    return bytes(data)


def fake_signed(native):
    data=bytearray(native)
    data.extend(b'\0'*((-len(data))%8))
    offset=len(data)
    data.extend(b'SIMULATE')  # invalid synthetic certificate; never passed to Windows trust
    start=88
    struct.pack_into('<II',data,start+144,offset,8)
    struct.pack_into('<I',data,start+64,0x01020304)
    return bytes(data)


def zip_bytes(members):
    out=io.BytesIO()
    with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as z:
        for name,data in members:
            z.writestr(name,data)
    return out.getvalue()


class PolicyTests(unittest.TestCase):
    def setUp(self):
        self.native = fake_native()
        self.source = {'commit':'a'*40,'dirty':False}
        self.contract = {'schemaVersion':1,'bindingRevision':6,'parameterCount':72,'sha256':'b'*64}
        self.evidence = {'status':'built','platform':'x64','configuration':'Release','buildExitCode':0,
                         'source':self.source, 'contract':{k:v for k,v in self.contract.items() if k!='sha256'},
                         'binary':{'sha256':release.sha(self.native),'bytes':len(self.native)}}
        self.manifest=release.get_panel_manifest(ROOT)
        self.panel_entries={'manifest.json':release.json_bytes(self.manifest),'index.html':b'<html>fixture</html>',
                            'dist/main.js':b'// intentionally synthetic', 'dist/main.css':b'/* fixture */'}
        self.panel=zip_bytes(self.panel_entries.items())
        self.panel_receipt={'files':release.file_map(self.panel_entries)}

    def test_duplicate_json_keys_and_nan_refused(self):
        for text in (b'{"a":1,"a":2}',b'{"a": NaN}'):
            with self.assertRaises(ValueError): release.load_json(text)

    def test_safe_zip_bounded(self):
        self.assertEqual(release.safe_zip(self.panel),self.panel_entries)
        for name in ('../x','/x','C:/x','foo\\x','a//b','a/../b','foo./x','CON/x','a?.js','aux.txt'):
            with self.subTest(name=name), self.assertRaises(ValueError):
                release.safe_zip(zip_bytes([(name,b'bad')]))

    def test_zip_case_collision_and_file_dir_conflicts(self):
        for members in ([('X',b'a'),('x',b'b')],[('A',b'a'),('a/file',b'b')]):
            with self.assertRaises(ValueError): release.safe_zip(zip_bytes(members))

    def test_zip_link_rejected(self):
        info=zipfile.ZipInfo('link')
        info.create_system=3
        info.external_attr=0o120777<<16
        with self.assertRaises(ValueError): release.safe_zip(zip_bytes([(info,b'../target')]))

    def test_panel_exact_match(self):
        self.assertEqual(release.validate_panel(self.panel,self.manifest,self.panel_receipt)['id'],release.PANEL_ID)
        for entries in (
            {**self.panel_entries,'dist/main.js':b'changed'},
            {**self.panel_entries,'secret.key':b'not a real secret'},
            {k:v for k,v in self.panel_entries.items() if k!='dist/main.css'},
        ):
            with self.assertRaises(ValueError):
                release.validate_panel(zip_bytes(entries.items()),self.manifest,self.panel_receipt)

    def test_panel_id_and_host_mismatch(self):
        for bad in ({**self.manifest,'id':'different'},
                    {**self.manifest,'host':[self.manifest['host']]},
                    {**self.manifest,'version':'999.0.0'}):
            with self.assertRaises(ValueError):
                release.panel_identity({**self.panel_entries,'manifest.json':release.json_bytes(bad)},self.manifest)

    def test_pe_architecture_and_bounds(self):
        self.assertFalse(release.pe_image(self.native)[1])
        for where,value in ((68,0x14c),(88,0x10b),(68+18,0)):
            buf=bytearray(self.native); struct.pack_into('<H',buf,where,value)
            with self.assertRaises(ValueError): release.pe_image(bytes(buf))
        with self.assertRaises(ValueError): release.pe_image(self.native[:128])
        with self.assertRaises(ValueError): release.pe_image(b'not a binary')

    def test_native_evidence_rejects_dirty_stale_or_wrong_contract(self):
        self.assertFalse(release.validate_native(self.native,self.native,self.evidence,self.source,self.contract))
        for bad in (
            {**self.evidence,'source':{'commit':'c'*40,'dirty':False}},
            {**self.evidence,'source':{'commit':'a'*40,'dirty':True}},
            {**self.evidence,'contract':{'schemaVersion':1,'bindingRevision':5,'parameterCount':70}},
            {**self.evidence,'status':'failed'}, {**self.evidence,'buildExitCode':1},
            {**self.evidence,'binary':{'sha256':'c'*64,'bytes':len(self.native)}},
        ):
            with self.assertRaises(ValueError): release.validate_native(self.native,self.native,bad,self.source,self.contract)

    def test_signing_normalization_is_not_signature_validation(self):
        signed=fake_signed(self.native)
        self.assertTrue(release.validate_native(self.native,signed,self.evidence,self.source,self.contract))
        tampered=bytearray(signed);tampered[512]^=1
        with self.assertRaises(ValueError): release.validate_native(self.native,bytes(tampered),self.evidence,self.source,self.contract)
        with self.assertRaises(ValueError): release.validate_native(self.native,signed+b'x',self.evidence,self.source,self.contract)

    def test_pe_real_import_directory_and_delay_dependencies(self):
        native=fake_imports(['KERNEL32.DLL','VCRUNTIME140.dll'],delay_module='CRYPT32.DLL')
        self.assertEqual(release.require_resolvable_imports(native),['crypt32.dll','kernel32.dll','vcruntime140.dll'])
        for module in ('libcrypto-3-x64.dll','OpenCL.dll','strange.dll'):
            with self.assertRaises(ValueError): release.require_resolvable_imports(fake_imports(['KERNEL32.DLL'],delay_module=module))
        self.assertEqual(release.require_resolvable_imports(fake_imports(['KERNEL32.DLL'],kind='exe'),'exe'),['kernel32.dll'])
        with self.assertRaises(ValueError): release.require_resolvable_imports(fake_imports(['KERNEL32.DLL'],kind='exe'))

    def test_native_version_stage_and_pipl_provenance(self):
        self.assertIsNone(release.native_component_version({}))
        version={'version':'0.1.1','stage':'development','piplVersion':1}
        self.assertEqual(release.native_component_version({'componentVersion':version}),version)
        with self.assertRaises(ValueError): release.native_component_version({'componentVersion':version},commercial=True)
        commercial={**version,'stage':'release'}
        self.assertEqual(release.native_component_version({'componentVersion':commercial},commercial=True),commercial)

    def test_setup_signing_preserves_program_and_requires_commercial_channel(self):
        original=fake_imports(['KERNEL32.dll'],kind='exe')
        signed=fake_signed(original)
        build_setup.check_signed_image(original,signed)
        changed=bytearray(signed)
        changed[512]^=1
        for invalid in [original,bytes(changed),signed+b'extra']:
            with self.assertRaises(ValueError):
                build_setup.check_signed_image(original,invalid)
        with self.assertRaisesRegex(ValueError,'commercial'):
            build_setup.sign_setup(None,original,{'channel':'host-validation'},'https://example.org',{})
        for url in ['http://example.org','https://u:p@example.org/']:
            with self.assertRaisesRegex(ValueError,'HTTPS'):
                build_setup.sign_setup(None,original,{'channel':'commercial','publisherThumbprint':'A'*40},url,{})

    def test_license_and_activation_pins_and_imports(self):
        pins={'publicKeyPinSha256':'d'*64,'cryptoLibSha256':'e'*64}
        self.assertEqual(release.licensing_identity({'licenseProfile':'commercial','licensing':pins}),pins)
        for evidence in ({'licenseProfile':'development','licensing':pins},{'licenseProfile':'commercial','licensing':{}}):
            with self.assertRaises(ValueError): release.licensing_identity(evidence)
        binary=fake_imports(['KERNEL32.dll'],kind='exe')
        evidence={'licenseProfile':'commercial',**pins,'sourceCommit':self.source['commit'],'sourceDirty':False,
                  'hostCertified':False,'sha256':release.sha(binary),'externalCryptoDlls':[],
                  'peImports':['KERNEL32.dll'],'apiBase':'https://example.invalid/v1'}
        self.assertEqual(release.validate_activation(binary,binary,evidence,self.source,pins),(False,['kernel32.dll']))
        for bad in ({**evidence,'cryptoLibSha256':'c'*64},{**evidence,'peImports':['USER32.dll']},
                    {**evidence,'apiBase':'https://user:password@example.invalid'},{**evidence,'sourceDirty':True}):
            with self.assertRaises(ValueError): release.validate_activation(binary,binary,bad,self.source,pins)

    def test_installer_source_signature_wrapper(self):
        original=b'# Original script\r\nWrite-Output "fixture"\r\n'
        body,b=release.installer_source(original); self.assertFalse(b)
        signed=original+b'# SIG # Begin signature block\r\n# SIMULATED\r\n# SIG # End signature block\r\n'
        self.assertEqual(release.installer_source(signed),(body,True))
        with self.assertRaises(ValueError): release.installer_source(signed+b'Write-Output "tampered"')
        with self.assertRaises(ValueError): release.installer_source(b'x\n# SIG # End signature block')

    def test_host_operator_gate_exact_artifacts(self):
        evidence={'kind':'physical-windows-host','source':self.source,
                  'nativeSha256':release.sha(self.native),'panelSha256':release.sha(self.panel),
                  'gates':{gate:{'status':'PASS','evidence':'SYNTHETIC fixture only','operator':'TEST ONLY'} for gate in release.HOST_GATES}}
        release.validate_host(evidence,self.source,release.sha(self.native),release.sha(self.panel))
        missing=copy.deepcopy(evidence);missing['gates'].pop(release.HOST_GATES[0])
        pending=copy.deepcopy(evidence);pending['gates'][release.HOST_GATES[0]]['status']='NOT_YET_TESTED'
        for bad in (missing,pending,{**evidence,'kind':'synthetic-host'}, {**evidence,'panelSha256':'c'*64}):
            with self.assertRaises(ValueError): release.validate_host(bad,self.source,release.sha(self.native),release.sha(self.panel))


class CLIIntegrationTest(unittest.TestCase):
    def setUp(self):
        # Real repository source check, no stubbed generation command.
        self.source,self.contract=release.source(ROOT)
        self.temp=tempfile.TemporaryDirectory(prefix='statemotion-synthetic-release-')
        self.addCleanup(self.temp.cleanup)
        self.dir=Path(self.temp.name)
        self.native=fake_native()
        self.original=self.dir/'synthetic-original.aex';self.original.write_bytes(self.native)
        self.native_path=self.dir/'synthetic-release.aex';self.native_path.write_bytes(self.native)
        self.native_receipt=self.dir/'native-fixture.json'
        self.native_receipt.write_bytes(release.json_bytes({'status':'built','platform':'x64','configuration':'Release','buildExitCode':0,
            'source':self.source,'contract':{k:v for k,v in self.contract.items() if k!='sha256'},'synthetic':True,
            'binary':{'sha256':release.sha(self.native),'bytes':len(self.native),'path':'SYNTHETIC C:/private/user/build'},
            'tools':{'fixture':'SYNTHETIC private SDK path'}}))
        manifest=release.get_panel_manifest(ROOT)
        entries={'manifest.json':release.json_bytes(manifest),'index.html':b'<html>SYNTHETIC FIXTURE</html>',
                 'dist/main.js':b'// synthetic fixture, not UXP', 'dist/main.css':b'/* synthetic */'}
        self.panel=self.dir/'synthetic-panel.ccx';self.panel.write_bytes(zip_bytes(entries.items()))
        self.panel_receipt=self.dir/'panel-fixture.json'
        self.panel_receipt.write_bytes(release.json_bytes({'kind':'fresh-lockfile-panel-build','source':self.source,
            'contract':self.contract,'panel':release.panel_identity(entries,manifest),'files':release.file_map(entries),'synthetic':True}))
        self.out=self.dir/'synthetic-package'
        self.base_args=['assemble','--root',str(ROOT),'--panel',str(self.panel),'--panel-evidence',str(self.panel_receipt),
              '--native',str(self.native_path),'--native-original',str(self.original),'--native-evidence',str(self.native_receipt),
              '--installer',str(ROOT/'tools/distribution/Install-StateMotion.ps1'),'--output',str(self.out)]

    def run_cli(self,*args):
        return subprocess.run([sys.executable,'-B',str(CLI),*args],capture_output=True,text=True)

    def test_internal_panel_isolated_from_standard_and_commercial(self):
        manifest=release.qa_manifest(release.get_panel_manifest(ROOT))
        entries=release.safe_zip(self.panel.read_bytes())
        entries['manifest.json']=release.json_bytes(manifest)
        with self.assertRaises(ValueError):
            release.panel_identity(entries,manifest,qa=True)
        entries['dist/main.js']=release.QA_MARKER+b'\n'+entries['dist/main.js']
        self.panel.write_bytes(zip_bytes(entries.items()))
        evidence=json.loads(self.panel_receipt.read_bytes())
        evidence.update(files=release.file_map(entries),panel=release.panel_identity(entries,manifest,qa=True),
                        packageSha256=release.sha(self.panel.read_bytes()))
        self.panel_receipt.write_bytes(release.json_bytes(evidence))
        for flags in (['--channel','commercial','--qa-2602'],['--channel','host-validation']):
            result=self.run_cli(*self.base_args,*flags)
            self.assertNotEqual(result.returncode,0)
            self.assertFalse(self.out.exists())
        result=self.run_cli(*self.base_args,'--channel','host-validation','--qa-2602')
        self.assertEqual(result.returncode,0,result.stderr)
        digest=json.loads(result.stdout)['manifestSha256']
        package,files=build_setup.package_snapshot(self.out,digest,True)
        self.assertIn(b'qa2602 = true',build_setup.pin_header(package,files))
        self.assertEqual(package['panelId'],release.QA_ID)
        self.assertEqual(package['minimumPremiere'],'26.0.2')
        with self.assertRaises(ValueError):
            build_setup.package_snapshot(self.out,digest)

    def test_cli_fixture_assemble_verify_tamper_and_no_overwrite(self):
        result=self.run_cli(*self.base_args,'--channel','host-validation')
        self.assertEqual(result.returncode,0,result.stderr)
        package=json.loads(result.stdout)
        self.assertEqual(package['hostValidation'],'NOT_YET_TESTED')
        self.assertEqual(package['channel'],'host-validation')
        self.assertTrue(self.out.is_dir())
        receipt=(self.out/'native-evidence.json').read_text()
        self.assertNotIn('private/user',receipt)
        self.assertNotIn('SDK path',receipt)
        args=['verify','--directory',str(self.out),'--trusted-manifest-sha256',package['manifestSha256']]
        self.assertEqual(self.run_cli(*args).returncode,0)
        self.assertNotEqual(self.run_cli(*args[:-1],'0'*64).returncode,0)
        self.assertNotEqual(self.run_cli(*self.base_args,'--channel','host-validation').returncode,0)
        self.assertNotEqual(self.run_cli('check-update','--directory',str(self.out),
            '--trusted-manifest-sha256',package['manifestSha256'],'--installed-version','0.0.1').returncode,0)
        with (self.out/'StateMotion.aex').open('ab') as stream: stream.write(b'altered')
        self.assertNotEqual(self.run_cli(*args).returncode,0)

    def test_repeatable_archive_exact_inventory(self):
        result=self.run_cli(*self.base_args,'--channel','host-validation')
        self.assertEqual(result.returncode,0,result.stderr)
        digest=json.loads(result.stdout)['manifestSha256']
        first=self.dir/'first.zip';second=self.dir/'second.zip'
        with self.assertRaises(ValueError): build_setup.package_snapshot(self.out,digest)
        manifest,snapshot=build_setup.package_snapshot(self.out,digest,True)
        header=build_setup.pin_header(manifest,snapshot)
        self.assertIn(digest.encode(),header)
        self.assertIn(b'hostValidation = true',header)
        self.assertIn(release.sha(snapshot['Install-StateMotion.ps1']).encode(),header)
        a=update_catalog.archive_release(self.out,digest,first)
        b=update_catalog.archive_release(self.out,digest,second)
        self.assertEqual(a,b); self.assertEqual(first.read_bytes(),second.read_bytes())
        with self.assertRaises(FileExistsError): update_catalog.archive_release(self.out,digest,first)
        with self.assertRaises(ValueError):
            update_catalog.prepare_record(self.out,digest,first,'https://example.invalid/a.zip','stable',1000,self.dir/'catalog.json',now=1000)
        sums=self.out/'SHA256SUMS.txt'; canonical=sums.read_bytes(); self.assertNotIn(b'\r\n',canonical)
        sums.write_bytes(canonical.replace(b'\n',b'\r\n')); release.verify_directory(self.out,digest)
        sums.write_bytes(canonical)
        (self.out/'unapproved.exe').write_bytes(b'not package payload')
        with self.assertRaises(ValueError): update_catalog.archive_release(self.out,digest,self.dir/'extra.zip')
        with self.assertRaises(ValueError): release.verify_directory(self.out,digest)
        (self.out/'unapproved.exe').unlink()
        (self.out/'SHA256SUMS.txt').write_bytes(b'wrong checksum sidecar')
        with self.assertRaises(ValueError): update_catalog.archive_release(self.out,digest,self.dir/'wrong.zip')

    def test_commercial_unsigned_fails_without_output(self):
        result=self.run_cli(*self.base_args,'--channel','commercial')
        self.assertNotEqual(result.returncode,0,result.stdout)
        self.assertIn('signed',result.stderr)
        self.assertFalse(self.out.exists())

    def test_licensed_host_validation_candidate_requires_exact_activation(self):
        # Still synthetic/non-loadable: exercises profile and imports only.
        native=fake_imports(['KERNEL32.dll'])
        self.native_path.write_bytes(native);self.original.write_bytes(native)
        receipt=json.loads(self.native_receipt.read_text())
        pins={'publicKeyPinSha256':'d'*64,'cryptoLibSha256':'e'*64}
        receipt['licenseProfile']='commercial';receipt['licensing']=pins
        receipt['binary']['sha256']=release.sha(native);receipt['binary']['bytes']=len(native)
        self.native_receipt.write_bytes(release.json_bytes(receipt))
        missing=self.run_cli(*self.base_args,'--channel','host-validation')
        self.assertNotEqual(missing.returncode,0,missing.stdout)
        self.assertIn('matching activation',missing.stderr)
        activation=fake_imports(['KERNEL32.dll'],kind='exe')
        act_path=self.dir/'synthetic-activation.exe';act_path.write_bytes(activation)
        act_evidence=self.dir/'activation-fixture.json'
        evidence={'licenseProfile':'commercial',**pins,'sourceCommit':self.source['commit'],'sourceDirty':False,
                  'hostCertified':False,'sha256':release.sha(activation),'externalCryptoDlls':[],
                  'peImports':['KERNEL32.dll'],'apiBase':'https://example.invalid'}
        act_evidence.write_bytes(release.json_bytes(evidence))
        notices=self.dir/'NOTICE.fixture.txt';notices.write_text('SYNTHETIC NOTICE ONLY: not a real commercial license statement or redistribution grant.')
        args=[*self.base_args,'--channel','host-validation','--activation',str(act_path),'--activation-original',str(act_path),
              '--activation-evidence',str(act_evidence),'--third-party-notices',str(notices)]
        evidence['publicKeyPinSha256']='a'*64;act_evidence.write_bytes(release.json_bytes(evidence))
        rejected=self.run_cli(*args);self.assertNotEqual(rejected.returncode,0,rejected.stdout);self.assertFalse(self.out.exists())
        evidence.update(pins);act_evidence.write_bytes(release.json_bytes(evidence))
        result=self.run_cli(*args)
        self.assertEqual(result.returncode,0,result.stderr)
        manifest=release.verify_directory(self.out,json.loads(result.stdout)['manifestSha256'])
        self.assertEqual(manifest['licenseProfile'],'commercial')
        self.assertEqual(manifest['channel'],'host-validation')
        self.assertNotIn('hostEvidence',manifest['artifacts'])
        self.assertEqual(manifest['artifacts']['activation']['sha256'],release.sha(activation))

    def test_explicit_hybrid_gate_exact_inventory_receipts_and_pins(self):
        # Synthetic non-loadable addon/CCX/UDT attestation tests only. The real
        # official UDT and SDK are external prerequisites, not represented here.
        native=fake_imports(['KERNEL32.dll']);self.native_path.write_bytes(native);self.original.write_bytes(native)
        pins={'publicKeyPinSha256':'d'*64,'cryptoLibSha256':'e'*64}
        native_receipt=json.loads(self.native_receipt.read_text());native_receipt['licenseProfile']='commercial';native_receipt['licensing']=pins
        native_receipt['binary'].update(sha256=release.sha(native),bytes=len(native));self.native_receipt.write_bytes(release.json_bytes(native_receipt))
        activation=fake_imports(['KERNEL32.dll'],kind='exe');act=self.dir/'activation-fixture.exe';act.write_bytes(activation)
        act_receipt=self.dir/'activation.json';origin='https://example.invalid'
        act_receipt.write_bytes(release.json_bytes({'licenseProfile':'commercial',**pins,'sourceCommit':self.source['commit'],'sourceDirty':False,
            'hostCertified':False,'sha256':release.sha(activation),'externalCryptoDlls':[],'peImports':['KERNEL32.dll'],'apiBase':origin}))
        notices=self.dir/'notice.txt';notices.write_text('SYNTHETIC NOTICE ONLY: no actual commercial license or redistribution entitlement.')
        original=fake_addon(); addon=self.dir/'synthetic.uxpaddon';addon.write_bytes(original)
        self.assertEqual(release.addon_exports(original),['UXPAddonInit'])
        receipt={'schema':1,'kind':'stateMotion-uxp-license-addon','licenseProfile':'commercial','sourceCommit':self.source['commit'],'sourceDirty':False,
                 'target':'windows-x64','name':release.HYBRID_NAME,'apiBase':origin,**pins,'sha256':release.sha(original),
                 'sdkHeaderSha256':{n:'a'*64 for n in ('UxpAddon.h','UxpAddonShared.h','UxpAddonTypes.h')},
                 'imports':['kernel32.dll','crypt32.dll'],'hostCertified':False,'udtPackaged':False}
        addon_evidence=self.dir/'addon.json';addon_evidence.write_bytes(release.json_bytes(receipt))
        base=release.get_panel_manifest(ROOT);hybrid=release.hybrid_manifest(base,origin)
        panel_entries={'manifest.json':release.json_bytes(hybrid),'index.html':b'<html>SYNTHETIC</html>','dist/main.js':b'// fixture',
                       'dist/main.css':b'/* fixture */',release.HYBRID_ADDON:original}
        self.panel.write_bytes(zip_bytes(panel_entries.items()))
        stage={'schema':1,'kind':'hybrid-panel-staging','sourceCommit':self.source['commit'],'target':'windows-x64','hostCertified':False,'udtPackaged':False,
               'addonOriginalSha256':release.sha(original),'addonSha256':release.sha(original),'addonSigned':False,'publisherThumbprint':None,
               'addonReceiptSha256':release.sha(addon_evidence.read_bytes()),'files':release.file_map(panel_entries)}
        self.panel_receipt.write_bytes(release.json_bytes(stage));udt_receipt=self.dir/'udt.json'
        udt={'kind':'actual-adobe-udt-package','sourceCommit':self.source['commit'],'sourceDirty':False,'stageReceiptSha256':release.sha(self.panel_receipt.read_bytes()),
             'ccxSha256':release.sha(self.panel.read_bytes()),'addonSha256':release.sha(original),'operator':'SYNTHETIC','evidence':'SYNTHETIC no actual UDT executed'}
        udt_receipt.write_bytes(release.json_bytes(udt))
        lic_args=[*self.base_args,'--channel','host-validation','--activation',str(act),'--activation-original',str(act),'--activation-evidence',str(act_receipt),'--third-party-notices',str(notices)]
        args=[*lic_args,'--hybrid-panel','--hybrid-addon-original',str(addon),'--hybrid-addon-evidence',str(addon_evidence),'--udt-evidence',str(udt_receipt)]
        self.assertNotEqual(self.run_cli(*lic_args).returncode,0)
        self.assertNotEqual(self.run_cli(*lic_args,'--hybrid-panel').returncode,0)
        udt_receipt.write_bytes(release.json_bytes({**udt,'ccxSha256':'a'*64}));self.assertNotEqual(self.run_cli(*args).returncode,0)
        udt_receipt.write_bytes(release.json_bytes(udt))
        bad_addon=bytearray(original);struct.pack_into('<H',bad_addon,68,0x14c);addon.write_bytes(bad_addon)
        self.assertNotEqual(self.run_cli(*args).returncode,0);addon.write_bytes(original)
        bad_hybrid={**hybrid,'requiredPermissions':{**hybrid['requiredPermissions'],'network':{'domains':['https://other.invalid']}}}
        self.panel.write_bytes(zip_bytes({**panel_entries,'manifest.json':release.json_bytes(bad_hybrid)}.items()))
        self.assertNotEqual(self.run_cli(*args).returncode,0);self.panel.write_bytes(zip_bytes(panel_entries.items()))
        # zip_bytes timestamp may change; bind exact restored bytes.
        udt['ccxSha256']=release.sha(self.panel.read_bytes());udt_receipt.write_bytes(release.json_bytes(udt))
        act_bad=json.loads(act_receipt.read_bytes());act_bad['apiBase']='https://other.invalid';act_receipt.write_bytes(release.json_bytes(act_bad))
        wrong=self.run_cli(*args);self.assertNotEqual(wrong.returncode,0);self.assertIn('matching trust pins',wrong.stderr)
        act_bad['apiBase']=origin;act_receipt.write_bytes(release.json_bytes(act_bad))
        result=self.run_cli(*args);self.assertEqual(result.returncode,0,result.stderr)
        manifest=release.verify_directory(self.out,json.loads(result.stdout)['manifestSha256'])
        self.assertEqual(manifest['panelProfile'],'hybrid');self.assertEqual(manifest['hostValidation'],'NOT_YET_TESTED')
        public=release.load_json((self.out/'panel-evidence.json').read_bytes())
        self.assertEqual(public['addonSha256'],release.sha(original));self.assertEqual(public['addonExports'],['UXPAddonInit'])
        self.assertNotIn('operator',public)

    def test_stale_panel_evidence_fails_without_output(self):
        receipt=json.loads(self.panel_receipt.read_text()); receipt['contract']['bindingRevision']-=1
        self.panel_receipt.write_bytes(release.json_bytes(receipt))
        result=self.run_cli(*self.base_args,'--channel','host-validation')
        self.assertNotEqual(result.returncode,0,result.stdout)
        self.assertIn('stale',result.stderr)
        self.assertFalse(self.out.exists())


if __name__=='__main__': unittest.main()
