"""Packaging boundary tests. No Premiere or SDK execution."""
import io
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

import release
import windows_build as build


def archive(entries):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream,'w') as z:
        for name,data in entries.items():
            z.writestr(name,data)
    return stream.getvalue()


class WindowsBuildTests(unittest.TestCase):
    def test_sdk_discovery_does_not_guess(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            with self.assertRaises(ValueError):
                build.find_sdk(None,[root])
            for folder in ('SDK A','SDK B'):
                sdk = root/folder
                for file in ('Examples/Resources/PiPLTool.exe','Examples/Headers/AE_Effect.h'):
                    (sdk/file).parent.mkdir(parents=True)
                    (sdk/file).touch()
                if folder == 'SDK A':
                    self.assertEqual(build.find_sdk(None,[root]),sdk.resolve())
            with self.assertRaises(ValueError):
                build.find_sdk(None,[root])
            self.assertEqual(build.find_sdk(sdk,[root]),sdk.resolve())

    def test_only_adobe_manifest_serialization_is_accepted(self):
        manifest = release.get_panel_manifest(release.ROOT)
        packaged = json.dumps(manifest,indent=2).encode()
        entries = {'manifest.json': packaged+b'\n','index.html':b'html',
                   'dist/main.js':b'js','dist/main.css':b'css'}
        evidence = {'files':release.file_map(entries)}
        expected = {**entries,'manifest.json':packaged}
        blob = archive(expected)
        result = build.check_ccx(blob,entries,manifest,evidence)
        self.assertEqual(result['packageSha256'],release.sha(blob))
        self.assertEqual(result['files'],release.file_map(expected))
        for changed in (entries, {**expected,'dist/main.js':b'other'},
                        {**expected,'extra.exe':b'unexpected'},
                        {**expected,'manifest.json':packaged.replace(b'premierepro',b'other')}):
            with self.assertRaises(ValueError):
                build.check_ccx(archive(changed),entries,manifest,evidence)
        with self.assertRaises(ValueError):
            build.check_ccx(blob,expected,manifest,evidence)

class PremiereDiagnostics(unittest.TestCase):
    def test_fresh_backend_frames_required(self):
        from premiere_probe import inspect_frames
        lines=[f'frame={n} stage={stage}' for n in (1,2) for stage in (
            'backend-cuda result=0',
            'rendered-output sampleCount=5 nonzeroAlpha=4 nonzeroRGB=3 invalid=0',
            'render-result result=0')]
        self.assertEqual(inspect_frames(lines,'cuda'),2)
        with self.assertRaises(ValueError):
            inspect_frames(lines,'opencl')
        for bad in (lines[:-1],lines+lines,lines+['frame=3 stage=render-result result=-1'],
                    [line.replace('invalid=0','invalid=1') for line in lines],
                    [line.replace('nonzeroRGB=3','nonzeroRGB=0') for line in lines]):
            with self.assertRaises(ValueError):
                inspect_frames(bad,'cuda')

    def test_installed_and_running_module_provenance(self):
        from premiere_probe import find_installation,check_module
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder).resolve()
            digest=release.sha(b'candidate')
            binary=root/'StateMotion.aex'
            binary.write_bytes(b'candidate')
            self.assertEqual(find_installation([root],digest),binary)
            loaded=dict(path=str(binary),sha256=digest.upper(),premiereVersion='26.3')
            self.assertEqual(check_module([loaded],binary,digest),loaded)
            duplicate=root/'Plug-ins'/'StateMotion.aex'
            duplicate.parent.mkdir()
            duplicate.write_bytes(b'candidate')
            with self.assertRaises(ValueError):find_installation([root],digest)
            for modules in ([],[loaded,loaded],[dict(loaded,path=str(duplicate))],[dict(loaded,sha256='0'*64)]):
                with self.assertRaises(ValueError):check_module(modules,binary,digest)
