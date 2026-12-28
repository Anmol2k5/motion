import {el,clear} from './components.ts';
import type {LicenseController,LicenseUiState} from '../licensing/licenseController.ts';

/** The active view never creates a URL, native port, or credential store itself. */
export class LicenseCenterView {
  private generation=0;
  private unsubscribe?:()=>void;
  private eraseInput?:()=>void;
  constructor(private readonly controller:LicenseController|undefined,private readonly confirm:(message:string)=>Promise<boolean>){}
  dispose(){
    ++this.generation;this.unsubscribe?.();this.unsubscribe=undefined;this.eraseInput?.();this.eraseInput=undefined;
  }
  async render(target:HTMLElement):Promise<void>{
    this.dispose();const generation=this.generation;
    clear(target);
    const section=el('section',{class:'sm-license','aria-label':'Manage StateMotion license'});
    target.append(section);
    section.append(el('h2',{class:'sm-license-heading',text:'License & activation'}));
    if(!this.controller){
      section.append(el('p',{class:'sm-license-status',role:'status',text:'Native activation helper not connected'}));
      section.append(el('p',{class:'sm-license-detail',text:'This development build cannot activate or verify a commercial license from Premiere. No network request is made.'}));
      section.append(el('p',{class:'sm-license-detail',text:'A configured licensing service and matching signed native activation helper are required for this panel. Use the release-specific installer and activation guide when available.'}));
      return;
    }
    const controller=this.controller;
    const headline=el('h3',{class:'sm-license-heading'});
    const details=el('p',{class:'sm-license-detail'});
    const expiry=el('p',{class:'sm-license-expiry'});
    const status=el('div',{class:'sm-license-status',role:'status','aria-live':'polite'},[headline,details,expiry]);
    const key=el('input',{class:'sm-input',type:'password',autocomplete:'off','aria-label':'Purchase license key',placeholder:'SM1-…',spellcheck:'false',maxlength:'47'});
    this.eraseInput=()=>{key.value='';};
    const activate=el('button',{class:'sm-btn',type:'button',text:'Activate', 'data-license-action':'activate'});
    const trial=el('button',{class:'sm-btn secondary',type:'button',text:'Start trial','data-license-action':'trial'});
    const check=el('button',{class:'sm-btn secondary',type:'button',text:'Check local status','data-license-action':'check'});
    const restore=el('button',{class:'sm-btn secondary',type:'button',text:'Restore issued lease','data-license-action':'restore'});
    const renew=el('button',{class:'sm-btn secondary',type:'button',text:'Renew / recheck online','data-license-action':'renew'});
    const release=el('button',{class:'sm-btn secondary',type:'button',text:'Deactivate this installation','data-license-action':'deactivate'});
    const label=el('label',{class:'sm-license-key'},[el('span',{text:'Purchase key'}),key]);
    const online=el('div',{class:'sm-license-actions'},[activate,trial,renew,release]);
    const local=el('div',{class:'sm-license-actions'},[check,restore]);
    section.append(status,label,online,local,
      el('p',{class:'sm-license-detail',text:'The key is sent only on activation and is never stored in the panel. Activation and renewal are online; verified signed leases can work offline until the shown expiry. Deactivation releases this installation after a server response. Restart Premiere Pro and Media Encoder after activation, restoration, renewal or deactivation to refresh the renderer.'}));
    let confirming=false;
    const repaint=(state:LicenseUiState)=>{
      if(generation!==this.generation)return;
      const busy=state.busy||confirming;
      headline.textContent=state.heading;
      expiry.textContent=state.expiresAt?('Offline lease valid until '+new Date(state.expiresAt*1000).toISOString().slice(0,16).replace('T',' ')+' UTC'):'';
      details.textContent=state.detail+(state.busy?' Working…':'');
      section.setAttribute('aria-busy',String(busy));
      key.disabled=busy||!state.canActivate;
      label.style.display=state.canActivate?'':'none';
      if(!state.canActivate)key.value='';
      activate.textContent=state.phase==='recovery'?'Recover with purchase key':'Activate';
      activate.disabled=busy||!state.canActivate||!key.value.trim();
      trial.disabled=busy||!state.canTrial;
      renew.disabled=busy||!state.canRenew;
      release.disabled=busy||!state.canDeactivate;
      restore.disabled=busy||!state.canRestore;
      check.disabled=busy;
      activate.style.display=state.canActivate?'':'none';
      trial.style.display=state.canTrial?'':'none';
      renew.style.display=state.canRenew?'':'none';
      release.style.display=state.canDeactivate?'':'none';
      restore.style.display=state.canRestore?'':'none';
    };
    const activateEntered=async()=>{
      if(generation!==this.generation||controller.snapshot().busy||!controller.snapshot().canActivate)return;
      const value=key.value.trim();key.value='';
      if(value)await controller.activate(value);
      repaint(controller.snapshot());
    };
    activate.addEventListener('click',activateEntered);
    key.addEventListener('input',()=>repaint(controller.snapshot()));
    key.addEventListener('keydown',event=>{
      if(event.key==='Enter'&&!activate.disabled){event.preventDefault();return activateEntered();}
    });
    check.addEventListener('click',()=>controller.check());
    trial.addEventListener('click',()=>controller.trial());
    renew.addEventListener('click',()=>controller.renew());
    restore.addEventListener('click',()=>controller.restore());
    release.addEventListener('click',async()=>{
      if(confirming||controller.snapshot().busy||!controller.snapshot().canDeactivate)return;
      confirming=true;repaint(controller.snapshot());
      try{
        if(await this.confirm('Deactivate this installation? It will stop using its offline lease and release the activation when the service confirms.')){
          if(generation===this.generation)await controller.deactivate();
        }
      }catch{/* cancelled dialog; no operation performed */}
      finally{confirming=false;repaint(controller.snapshot());}
    });
    this.unsubscribe=controller.subscribe(repaint);
    // Initialization and refresh only read the native installation + encrypted cache.
    // No background activation or online request.
    await controller.check();
  }
}
