"""Actual OpenSSL Ed25519 fixture verification; no production keys or service."""
from __future__ import annotations
import io
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
import zipfile

import release
import update_catalog as catalog


class UpdateSchemaTests(unittest.TestCase):
    def setUp(self):
        self.rec = {'schemaVersion':1,'product':'StateMotion','target':'windows-x64','channel':'stable',
                    'version':'1.2.0','issuedAt':1000,'expiresAt':2000,'archiveUrl':'https://downloads.example.invalid/StateMotion.zip',
                    'archiveBytes':123,'archiveSha256':'a'*64,'manifestSha256':'b'*64,'publisherThumbprint':'C'*40}

    def test_strict_channel_target_expiry_and_size(self):
        self.assertEqual(catalog.check_record(release.json_bytes(self.rec),1500,'stable'),self.rec)
        for changes in ({'schemaVersion':True},{'channel':'beta'},{'target':'macOS'}, {'expiresAt':999},
                        {'expiresAt':catalog.MAX_AGE+1001},{'archiveBytes':True},{'archiveBytes':release.MAX_ARCHIVE+1},
                        {'version':'01.2.0'},{'publisherThumbprint':'c'*40},{'extra':True},
                        {'archiveUrl':'https://user:pw@example.invalid/a.zip'},{'archiveUrl':'https://example.invalid/a.zip?k=key'},
                        {'archiveUrl':'http://example.invalid/a.zip'},{'archiveUrl':'https://example.invalid:4242/a.zip'},
                        {'archiveUrl':'https://example.invalid/a.zip#x'}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                catalog.check_record(release.json_bytes({**self.rec,**changes}),1500,'stable')
        for now in (999,2000):
            with self.assertRaises(ValueError): catalog.check_record(release.json_bytes(self.rec),now,'stable')
        with self.assertRaises(ValueError): catalog.check_record(release.json_bytes(self.rec)+b' ',1500,'stable')

    def test_archive_hash_and_inventory_refused_before_extraction(self):
        with self.assertRaises(ValueError): catalog.check_archive(b'not matching', self.rec)
        b=io.BytesIO()
        with zipfile.ZipFile(b,'w') as z: z.writestr('../not-safe',b'fixture')
        data=b.getvalue()
        with self.assertRaises(ValueError): catalog.check_archive(data,{**self.rec,'archiveBytes':len(data),'archiveSha256':catalog.sha(data)})

    @unittest.skipUnless(shutil.which('openssl'), 'OpenSSL unavailable')
    def test_real_ed25519_signature_pin_replay_and_tamper(self):
        with tempfile.TemporaryDirectory() as t:
            d=Path(t); pem=d/'ephemeral.pem'; pub=d/'public.pem'; signed=d/'catalog.json'; sig=d/'catalog.sig'
            def run(*args):
                return subprocess.check_output(['openssl',*args],stderr=subprocess.DEVNULL)
            run('genpkey','-algorithm','ED25519','-out',str(pem)); run('pkey','-in',str(pem),'-pubout','-out',str(pub))
            der=run('pkey','-pubin','-in',str(pub),'-outform','DER'); pin=catalog.sha(der)
            signed.write_bytes(release.json_bytes(self.rec))
            run('pkeyutl','-sign','-inkey',str(pem),'-rawin','-in',str(signed),'-out',str(sig))
            def verify(installed='1.1.0', **kwargs):
                options={'now':1500,**kwargs}; return catalog.verify_catalog(signed,sig,pub,pin,'stable',installed,**options)
            self.assertTrue(verify()['updateAvailable']); self.assertFalse(verify('1.2.0')['updateAvailable']); self.assertFalse(verify('2.0.0')['updateAvailable'])
            self.assertFalse(verify()['archiveVerified']); self.assertTrue(verify(min_issued_at=1000)['updateAvailable'])
            with self.assertRaises(ValueError): verify(min_issued_at=1001)
            accepted=verify();self.assertTrue(verify(min_issued_at=1000,last_catalog_sha256=accepted['catalogSha256'])['updateAvailable'])
            with self.assertRaises(ValueError): verify(min_issued_at=1000,last_catalog_sha256='0'*64)
            with self.assertRaises(ValueError): verify(now=2000)
            with self.assertRaises(ValueError): catalog.verify_catalog(signed,sig,pub,'0'*64,'stable','1.1.0',now=1500)
            with self.assertRaises(ValueError): catalog.verify_catalog(signed,sig,pub,pin,'beta','1.1.0',now=1500)
            valid=signed.read_bytes(); signed.write_bytes(release.json_bytes({**self.rec,'version':'2.0.0'}))
            with self.assertRaises(ValueError): verify()
            signed.write_bytes(valid); sig.write_bytes(sig.read_bytes()[:-1])
            with self.assertRaises(ValueError): verify()

if __name__ == '__main__': unittest.main()
