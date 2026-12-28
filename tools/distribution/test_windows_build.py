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
