import {HttpLicenseRequests,LicenseClientError,isDeviceId,isExpiry} from './licenseClient.ts';
import {LicenseController,type NativeLicensePort,type NativeLicenseStatus} from './licenseController.ts';
import {UxpLicenseStore} from './licenseStore.ts';

interface LicenseAddon {
  panelLicenseCommand(request:string):unknown;
  licenseServiceOrigin():unknown;
}
const allowedErrors=new Set(['Input','Conflict','Denied','Storage','Unavailable']);
const wireLease=(lease:string)=>lease.length<=1200&&/^SM1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(lease);

/** Only the actual installed Hybrid addon can produce local verified state.
 * No arbitrary shell execution, localhost server, untrusted endpoint override,
 * user-supplied native path or JS-only entitlement decisions. */
export class HybridNativeLicensePort implements NativeLicensePort {
  constructor(private readonly addon:LicenseAddon){}
  private request(action:'device-id'|'inspect'|'install'|'clear',device='',lease=''):Record<string,unknown>{
    if((action==='device-id'&&(device||lease))||(action!=='device-id'&&!isDeviceId(device))||
       (lease&&!wireLease(lease))||((action==='install'||action==='clear')&&!lease))
      throw new LicenseClientError('Input');
    try{
      const raw=this.addon.panelLicenseCommand(['SM-PANEL1',action,device,lease,''].join('\n'));
      if(typeof raw!=='string'||raw.length>4096)throw new LicenseClientError('Protocol');
      const result:unknown=JSON.parse(raw);
      if(!result||typeof result!=='object'||Array.isArray(result))throw new LicenseClientError('Protocol');
      const record=result as Record<string,unknown>;
      if(record.ok===false){
        if(Object.keys(record).length!==2||typeof record.code!=='string'||!allowedErrors.has(record.code))
          throw new LicenseClientError('Protocol');
        const code=record.code;
        throw new LicenseClientError(code==='Input'||code==='Conflict'||code==='Denied'||code==='Storage'?code:'Unavailable');
      }
      if(record.ok!==true)throw new LicenseClientError('Protocol');
      return record;
    }catch(error){if(error instanceof LicenseClientError)throw error;throw new LicenseClientError('Unavailable');}
  }
  async deviceId(){
    const r=this.request('device-id');
    if(Object.keys(r).length!==2||!isDeviceId(r.deviceId))throw new LicenseClientError('Protocol');
    return r.deviceId;
  }
  async installLease(deviceId:string,lease:string){
    if(Object.keys(this.request('install',deviceId,lease)).length!==1)throw new LicenseClientError('Protocol');
  }
  async inspect(deviceId:string,expectedLease?:string):Promise<NativeLicenseStatus>{
    const r=this.request('inspect',deviceId,expectedLease??'');
    if(r.status==='verified'&&Object.keys(r).length===5&&(r.kind==='paid'||r.kind==='trial')&&
       isExpiry(r.expiresAt)&&typeof r.matchesLease==='boolean'){
      return {status:'verified',kind:r.kind,expiresAt:r.expiresAt,matchesLease:r.matchesLease};
    }
    if(Object.keys(r).length===2&&(r.status==='inactive'||r.status==='expired'||r.status==='invalid'))return {status:r.status};
    throw new LicenseClientError('Protocol');
  }
  async clearLease(deviceId:string,expectedLease:string){
    if(Object.keys(this.request('clear',deviceId,expectedLease)).length!==1)throw new LicenseClientError('Protocol');
  }
}
/** Development or unsupported hosts simply omit this provider. Commercial
 * builds must declare enableAddon and the exact compiled service origin. */
export function createHostLicenseController():LicenseController|undefined{
  try{
    const r=(globalThis as {require?:(name:string)=>unknown}).require;
    const native=r?.('statemotion-license.uxpaddon') as Partial<LicenseAddon>|undefined;
    if(!native||typeof native.panelLicenseCommand!=='function'||typeof native.licenseServiceOrigin!=='function')return;
    const origin=native.licenseServiceOrigin();
    if(typeof origin!=='string'||!/^https:\/\/[A-Za-z0-9.-]{1,253}$/.test(origin))return;
    return new LicenseController(UxpLicenseStore.fromHost(),new HybridNativeLicensePort(native as LicenseAddon),new HttpLicenseRequests(origin));
  }catch{return undefined;}
}
