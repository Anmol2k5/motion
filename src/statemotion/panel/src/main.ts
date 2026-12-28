import './ui/styles.css';
import {startPanel} from './bootstrap.ts';
import {PresetRepository} from './domain/presetStorage.ts';
import {UxpFs} from './host/uxpFs.ts';
import {UxpHostBridge} from './host/uxpHost.ts';
import {PremiereAdapter} from './host/premiereAdapter.ts';
import {UxpUserInteraction} from './host/userInteraction.ts';
import {createHostLicenseController} from './licensing/hostLicense.ts';
import {INTERNAL_PREMIERE_2602} from './domain/buildProfile.ts';
import {DiagnosticsView} from './ui/diagnosticsView.ts';
async function main():Promise<void>{
 const app=document.getElementById('app');if(!app)throw new Error('Missing app container');
 let target=app;
 if(INTERNAL_PREMIERE_2602){
  const banner=document.createElement('div');banner.className='sm-internal-banner';banner.setAttribute('role','status');
  banner.textContent='INTERNAL QA ONLY · Premiere 26.0.2 lab · Unsupported/unverified host · Use disposable projects';
  target=document.createElement('div');target.className='sm-internal-body';app.append(banner,target);
 }
 await startPanel(target,{repo:new PresetRepository(new UxpFs(),INTERNAL_PREMIERE_2602?'statemotion-internal-2602-data':'statemotion-panel-data'),adapter:new PremiereAdapter(new UxpHostBridge()),interaction:new UxpUserInteraction(),licenseController:INTERNAL_PREMIERE_2602?undefined:createHostLicenseController()});
}
main().catch(()=>{
 const app=document.getElementById('app');if(!app)return;
 const target=app.querySelector<HTMLElement>('.sm-internal-body')??app;
 if(INTERNAL_PREMIERE_2602){
  // Do not substitute a fake host adapter. Show genuine read-only API
  // diagnostics if this older UXP build cannot initialize the full panel.
  target.className='sm-internal-body sm-internal-fallback';
  new DiagnosticsView(()=>({lastErrorCode:'PanelInitFailed',lastOperation:'Internal lab initialization failed'})).render(target);
 }else target.textContent='StateMotion could not load. Reopen the panel or inspect the developer console.';
});
