import {isDeviceId,isExpiry,isLicenseKey,LicenseClientError,parseGrant,type LicenseGrant,type GrantKind,type LicenseRequests} from './licenseClient.ts';
import type {LicenseStore,StoredActivation} from './licenseStore.ts';

// The OS-native activation helper owns the protected install identity and lease file.
// A UI-only grant, expiry hint, or cached activation token can never authorize rendering.
export type NativeLicenseStatus =
  {status:'verified'; kind:GrantKind; expiresAt:number; matchesLease:boolean} |
  {status:'inactive'|'expired'|'invalid'};
export interface NativeLicensePort {
  deviceId(): Promise<string>;
  installLease(deviceId:string, signedLease:string): Promise<void>;
  inspect(deviceId:string, expectedLease?:string): Promise<NativeLicenseStatus>;
  clearLease(deviceId:string, expectedLease:string): Promise<void>;
}
export type LicensePhase = 'checking'|'inactive'|'verified'|'restore'|'expired'|'invalid'|'release-pending'|'recovery'|'unavailable';
export interface LicenseUiState {
  phase: LicensePhase;
  busy: boolean;
  canActivate: boolean;
  canTrial: boolean;
  canRenew: boolean;
  canRestore: boolean;
  canDeactivate: boolean;
  heading: string;
  detail: string;
  expiresAt?: number;
}
const initial=():LicenseUiState=>({
  phase:'checking',busy:false,canActivate:false,canTrial:false,canRenew:false,canRestore:false,canDeactivate:false,
  heading:'Checking this installation',detail:'Reading local activation status. No online requests are made.',
});
function empty(phase:LicensePhase,heading:string,detail:string):LicenseUiState {return {...initial(),phase,heading,detail};}
function errorText(error:unknown):string {
  return error instanceof LicenseClientError?error.message:'The activation could not be confirmed. Recheck this installation before retrying.';
}
export class LicenseController {
  private state=initial();
  private running=false;
  private listeners=new Set<(state:LicenseUiState)=>void>();
  constructor(private readonly store:LicenseStore, private readonly native:NativeLicensePort, private readonly requests:LicenseRequests) {}
  snapshot():LicenseUiState{return {...this.state,busy:this.running};}
  subscribe(listener:(state:LicenseUiState)=>void):()=>void{this.listeners.add(listener);listener(this.snapshot());return()=>this.listeners.delete(listener);}
  private notify(){for(const listener of this.listeners)try{listener(this.snapshot());}catch{/* a disposed view must not break a license operation */}}
  private publish(state:LicenseUiState){this.state=state;this.notify();}
  private async read():Promise<{deviceId:string; activation:StoredActivation|null}> {
    const deviceId=await this.native.deviceId();
    if(!isDeviceId(deviceId))throw new LicenseClientError('Storage');
    const activation=await this.store.read();
    if(activation&&activation.deviceId!==deviceId)throw new LicenseClientError('Storage');
    return {deviceId,activation};
  }
  private async localStatus():Promise<void> {
    const {deviceId,activation}=await this.read();
    if(activation?.phase==='releasing'||activation?.phase==='invalidating'){
      this.publish({...empty('release-pending','Release pending','The previous release or invalidation did not finish. Retry removal before using this activation.'),canDeactivate:true});
      return;
    }
    const nativeStatus=await this.native.inspect(deviceId,activation?.grant.lease);
    const verified=nativeStatus.status==='verified'&&isExpiry(nativeStatus.expiresAt)&&nativeStatus.expiresAt>Date.now()/1000&&
      (nativeStatus.kind==='paid'||nativeStatus.kind==='trial')&&
      (!activation||(nativeStatus.matchesLease&&nativeStatus.kind===activation.kind&&nativeStatus.expiresAt===activation.grant.expiresAt));
    if(verified&&nativeStatus.status==='verified'){
      if(activation){
        this.publish({...empty('verified',nativeStatus.kind==='trial'?'Trial verified':'License verified','Signed lease validated by the native activation bridge on this installation. Restart Premiere Pro and Media Encoder after activation or removal. Recheck online before expiry.'),canRenew:true,canDeactivate:true,expiresAt:nativeStatus.expiresAt});
      }else{
        this.publish({...empty('recovery','Native activation verified; recovery needed','The native helper has a valid lease but the encrypted panel cache is missing. Enter the same purchase key to recover management controls. For a lost trial, contact support.'),canActivate:true,expiresAt:nativeStatus.expiresAt});
      }
      return;
    }
    if(activation){
      const expired=nativeStatus.status==='expired'||activation.grant.expiresAt<=Date.now()/1000;
      this.publish({...empty(expired?'expired':'restore',expired?'Activation expired':'Native activation not confirmed',
        expired?'Renew this activation online. The server may require a new purchase.':'An issued lease is cached but not confirmed by the native helper. Retry local installation or renew online.'),
        canRestore:!expired,canRenew:true,canDeactivate:true});
      return;
    }
    this.publish({...empty('inactive','Not activated','Enter your purchase key or request a trial. Only the device identity and authorization fields are sent to the configured service.'),canActivate:true,canTrial:true});
  }
  private async run(work:()=>Promise<void>):Promise<void>{
    if(this.running)return;
    this.running=true;this.notify();
    try{await work();}
    catch(error){
      // Reinspect native state instead of claiming a server response rendered an effect.
      try{await this.localStatus();this.publish({...this.state,detail:errorText(error)+' '+this.state.detail});}
      catch{this.publish(empty('unavailable','Activation status unavailable',errorText(error)));}
    }finally{this.running=false;this.notify();}
  }
  async check(){return this.run(()=>this.localStatus());}
  async activate(input:string){
    return this.run(async()=>{
      if(!this.state.canActivate)throw new LicenseClientError('Conflict');
      const licenseKey=input.trim();
      if(!isLicenseKey(licenseKey))throw new LicenseClientError('Input');
      const {deviceId,activation}=await this.read();
      if(activation)throw new LicenseClientError('Conflict');
      const grant=await this.requests.activate(deviceId,licenseKey);
      await this.accept(deviceId,'paid',grant);
    });
  }
  async trial(){
    return this.run(async()=>{
      if(!this.state.canTrial)throw new LicenseClientError('Conflict');
      const {deviceId,activation}=await this.read();
      if(activation)throw new LicenseClientError('Conflict');
      const grant=await this.requests.trial(deviceId);
      await this.accept(deviceId,'trial',grant);
    });
  }
  private async accept(deviceId:string,kind:GrantKind,raw:LicenseGrant){
    const grant=parseGrant(raw);
    if(grant.expiresAt<=Date.now()/1000)throw new LicenseClientError('Protocol');
    // Persist the opaque renewal credential before importing the signed lease.
    // Failed writes can be retried with the same purchase key/device; the server is idempotent.
    await this.store.write({deviceId,kind,phase:'active',grant});
    await this.native.installLease(deviceId,grant.lease);
    await this.localStatus();
  }
  async restore(){
    return this.run(async()=>{
      if(!this.state.canRestore)throw new LicenseClientError('Conflict');
      const {deviceId,activation}=await this.read();
      if(!activation||activation.phase!=='active'||activation.grant.expiresAt<=Date.now()/1000)throw new LicenseClientError('Conflict');
      await this.native.installLease(deviceId,activation.grant.lease);
      await this.localStatus();
    });
  }
  async renew(){
    return this.run(async()=>{
      if(!this.state.canRenew)throw new LicenseClientError('Conflict');
      const {deviceId,activation}=await this.read();
      if(!activation||activation.phase!=='active')throw new LicenseClientError('Conflict');
      let grant:LicenseGrant;
      try{grant=await this.requests.renew(deviceId,activation.grant.activationToken);}
      catch(error){
        if(error instanceof LicenseClientError&&error.code==='Inactive'){
          // A definitive authenticated rejection invalidates the local cache;
          // a timeout, offline or rate limit does not end a valid signed lease.
          await this.store.write({...activation,phase:'invalidating'});
          await this.clearNative(deviceId,activation.grant.lease);
          await this.store.remove();
        }
        throw error;
      }
      await this.accept(deviceId,activation.kind,grant);
    });
  }
  private async clearNative(deviceId:string,expectedLease:string){
    await this.native.clearLease(deviceId,expectedLease);
    const status=await this.native.inspect(deviceId);
    if(status.status!=='inactive')throw new LicenseClientError('Conflict');
  }
  // Caller must get explicit confirmation (the actual mounted UI does).
  async deactivate(){
    return this.run(async()=>{
      if(!this.state.canDeactivate)throw new LicenseClientError('Conflict');
      const {deviceId,activation}=await this.read();
      if(!activation)throw new LicenseClientError('Conflict');
      // Durable intent before touching either side. Never re-import an offline lease
      // once release started, even if the HTTP outcome or storage removal is unknown.
      if(activation.phase==='active')await this.store.write({...activation,phase:'releasing'});
      await this.clearNative(deviceId,activation.grant.lease);
      if(activation.phase!=='invalidating')await this.requests.deactivate(deviceId,activation.grant.activationToken);
      await this.store.remove();
      await this.localStatus();
    });
  }
}
