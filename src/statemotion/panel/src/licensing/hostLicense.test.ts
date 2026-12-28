import assert from 'node:assert/strict';
import {HybridNativeLicensePort,createHostLicenseController} from './hostLicense.ts';
import {LicenseClientError} from './licenseClient.ts';
const device='1'.repeat(64);
let request='',output:unknown='{"ok":true,"deviceId":"'+device+'"}';
const addon={panelLicenseCommand:(value:string)=>{request=value;return output;},licenseServiceOrigin:()=> 'https://license.example.com'};
const port=new HybridNativeLicensePort(addon);
assert.equal(await port.deviceId(),device);
assert.equal(request,'SM-PANEL1\ndevice-id\n\n\n');
output='{"ok":true}';
await port.installLease(device,'SM1.YWJj.ZGVm');
assert.equal(request,'SM-PANEL1\ninstall\n'+device+'\nSM1.YWJj.ZGVm\n');
await port.clearLease(device,'SM1.YWJj.ZGVm');
assert.equal(request,'SM-PANEL1\nclear\n'+device+'\nSM1.YWJj.ZGVm\n');
await assert.rejects(()=>port.installLease(device,'SM1.bad\nextra.bad'),LicenseClientError);
await assert.rejects(()=>port.clearLease('wrong','SM1.X.Y'),LicenseClientError);
output='{"ok":true,"status":"verified","kind":"paid","expiresAt":2000000000,"matchesLease":true}';
assert.deepEqual(await port.inspect(device),{status:'verified',kind:'paid',expiresAt:2000000000,matchesLease:true});
for(const bad of [undefined,'true','{"ok":true,"status":"verified","kind":"paid","expiresAt":2000000000,"matchesLease":true,"activationToken":"secret"}',
  '{"ok":true,"status":"verified","kind":"debug","expiresAt":2000000000,"matchesLease":true}',
  '{"ok":false,"code":"UNEXPECTED"}','{"ok":true,"status":"inactive","secret":true}']){
    output=bad;await assert.rejects(()=>port.inspect(device),LicenseClientError);
}
output='{"ok":false,"code":"Denied"}';
await assert.rejects(()=>port.installLease(device,'SM1.X.Y'),(e)=>e instanceof LicenseClientError&&e.code==='Denied');
const global=globalThis as unknown as {require?: (name:string)=>unknown};
const last=global.require;
try{
  global.require=undefined;assert.equal(createHostLicenseController(),undefined);
  global.require=()=>({panelLicenseCommand:addon.panelLicenseCommand,licenseServiceOrigin:()=> 'http://127.0.0.1:1234'});assert.equal(createHostLicenseController(),undefined);
  global.require=(name)=>name==='statemotion-license.uxpaddon'?addon:
     {storage:{secureStorage:{length:0,key:()=>null,getItem:async()=>null,setItem:async()=>{},removeItem:async()=>{}}}};
  const controller=createHostLicenseController();
  assert.ok(controller);
  output='{"ok":true,"deviceId":"'+device+'"}'; // malformed inspect must not activate UI
  await controller.check();assert.equal(controller.snapshot().phase,'unavailable');
}finally{global.require=last;}
console.log('Hybrid native port strict protocol, device validation, unavailable fallback and production factory checks passed.');
