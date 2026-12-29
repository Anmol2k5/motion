import {createCollection} from './domain/collections.ts';
import {newId as collectionId} from './domain/ids.ts';
import {el,clear} from './ui/components.ts';
import {ViewRouter} from './ui/routing.ts';
import {LibraryView} from './ui/library.ts';
import {InspectorView} from './ui/inspector.ts';
import {ManageView} from './ui/manage.ts';
import {DiagnosticsView} from './ui/diagnosticsView.ts';
import {LicenseCenterView} from './ui/licenseCenter.ts';
import {mountAdvancedCurveEditor} from './ui/advancedCurveEditor.ts';
import {mountNativeBakePanel} from './ui/nativeBakePanel.ts';
import {createNativeBakeAdapter,type NativeBakeAdapter} from './host/nativeBake.ts';
import {linearCurve} from './domain/advancedCurve.ts';
import {supportsKeyframePreset} from './domain/keyframeCompatibility.ts';
import type {StateMotionPreset} from './domain/presetSchema.ts';
import type {LicenseController} from './licensing/licenseController.ts';
import {EXPECTED_MATCH_NAME,type DiagnosticInput} from './domain/diagnostics.ts';
import {checkCompatibility,CompatLevel} from './domain/compatibility.ts';
import {toggleFavorite} from './domain/favorites.ts';
import {buildUserPresetFromConfig} from './domain/presetSchema.ts';
import {BUNDLED_PRESETS} from './starter/bundledPresets.ts';
import type {PresetRepository} from './domain/presetStorage.ts';
import type {PremiereAdapter,ApplyReport} from './host/premiereAdapter.ts';
import type {UserInteraction} from './host/userInteraction.ts';
export interface PanelDependencies {repo:PresetRepository;adapter:PremiereAdapter;interaction:UserInteraction;licenseController?:LicenseController;nativeBakeAdapter?:NativeBakeAdapter|null;}
const activePanels=new WeakMap<HTMLElement,()=>void>();
export async function startPanel(app:HTMLElement,{repo,adapter,interaction,licenseController,nativeBakeAdapter}:PanelDependencies):Promise<void>{
 activePanels.get(app)?.();clear(app);await repo.init();await repo.installBundled(BUNDLED_PRESETS);
 let selectionRequest=0,contextRequest=0,activeTab=0,active=true;
 let contextTimer:ReturnType<typeof setTimeout>|undefined;
 const selectionBadge=el('span',{class:'sm-selection-status sm-status-chip',role:'status','aria-live':'polite','data-state':'idle',text:'Check video selection'});
 const refreshButton=el('button',{class:'sm-btn secondary sm-selection-refresh','data-action':'refresh-selection-context','aria-label':'Refresh video selection',text:'Refresh'});
 const globalResult=el('div',{class:'sm-global-result',role:'status','aria-live':'polite','data-state':'idle'});
 const editSelection=el('button',{class:'sm-btn secondary sm-edit-selection','data-action':'edit-current-selection',text:'Edit selection'});
 editSelection.disabled=true;
 const resultText=el('span',{class:'sm-global-result-text'});
 globalResult.append(resultText,editSelection);
 globalResult.style.display='none';
 const header=el('div',{class:'sm-panel-header'},[
  el('div',{class:'sm-panel-heading'},[
   el('div',{class:'sm-brand'},[el('span',{class:'sm-brand-mark','aria-hidden':'true',text:'S'}),el('strong',{text:'StateMotion'})]),
  ]),
  el('div',{class:'sm-selection-context'},[selectionBadge,refreshButton]),
 ]);
 let curve=linearCurve(),chosenKeyframePreset:StateMotionPreset|undefined;
 let advancedEditor:ReturnType<typeof mountAdvancedCurveEditor>|undefined;
 let nativeBake:ReturnType<typeof mountNativeBakePanel>|undefined;
 // Own the adapter for the panel session rather than for an individual tab.
 // Reviews remain view-scoped; only verified bake recovery receipts persist.
 let sessionBake=nativeBakeAdapter??null;
 if(nativeBakeAdapter===undefined)try{sessionBake=createNativeBakeAdapter()??null;}catch{/* Unsupported host remains unavailable. */}
 const diagnostic:DiagnosticInput={effectMatchName:EXPECTED_MATCH_NAME,selectionCount:0,contractStatus:'unknown',lastOperation:'none'};
 const reflectSelection=async(detection:Awaited<ReturnType<PremiereAdapter['detectSelection']>>,request:number)=>{
  if(!active||request!==contextRequest)return;
  const clips=[...detection.supported,...detection.unsupported];
  const selected=clips.length,compatible=detection.supported.length;
  diagnostic.selectionCount=selected;diagnostic.selectionStatus=selected?`${selected} video clip(s)`:'none';
  diagnostic.contractStatus=compatible?'compatible':'unknown';
  const summary=selected===0?'No video clip selected':
   `${selected} video clip${selected===1?'':'s'} selected · ${compatible} compatible${compatible<selected?', '+(selected-compatible)+' need check':''}`;
  if(selectionBadge.textContent!==summary)selectionBadge.textContent=summary;
  selectionBadge.setAttribute('data-state',selected?'selected':'none');
  editSelection.disabled=compatible===0;
  if(!compatible&&clips.length){
   try{
    const compat=checkCompatibility(await adapter.getContract(clips[0]));
    if(active&&request===contextRequest)diagnostic.contractStatus=compat.level===CompatLevel.Ok?'compatible':compat.level===CompatLevel.ReadOnly?'read-only':'incompatible';
   }catch{/* Selection count was independently read; only the contract is unknown. */}
  }
 };
 const unavailableContext=(request:number)=>{
  if(!active||request!==contextRequest)return;
  selectionBadge.textContent='Video selection unavailable';selectionBadge.setAttribute('data-state','unavailable');editSelection.disabled=true;
  diagnostic.selectionCount=0;diagnostic.selectionStatus='unavailable';diagnostic.contractStatus='unknown';
 };
 const invalidateContext=()=>{
  ++contextRequest;clearTimeout(contextTimer);
  selectionBadge.textContent='Check video selection';selectionBadge.setAttribute('data-state','idle');editSelection.disabled=true;
  diagnostic.selectionCount=0;diagnostic.selectionStatus='not checked';diagnostic.contractStatus='unknown';
 };
 const refreshContext=async()=>{
  const request=++contextRequest;
  selectionBadge.setAttribute('data-state','checking');selectionBadge.textContent='Checking video selection.';editSelection.disabled=true;
  try{await reflectSelection(await adapter.detectSelection(),request);}
  catch{unavailableContext(request);}
 };
 const record=(report:ApplyReport,label:string,receipt:'applied'|'saved'='applied')=>{
  diagnostic.lastOperation=`${label}: ${report.applied.length} ${receipt}, ${report.failed.length} failed, ${report.skipped.length} skipped`;
  diagnostic.lastErrorCode=report.failed.length?'OperationFailed':report.warning?'StorageWriteFailed':null;
  if(!active)return;
  resultText.textContent='Last operation — '+diagnostic.lastOperation+(report.warning?' · '+report.warning:'');
  globalResult.setAttribute('data-warning',String(!!report.warning));
  globalResult.setAttribute('data-state',report.failed.length?'failed':report.applied.length?'applied':'skipped');
  globalResult.style.display='';
  if(activeTab<2)void refreshContext();
 };
 const getLibrary=()=>repo.getLibrary();
 const capture=async():Promise<boolean>=>{
  const route=selectionRequest;
  const current=()=>active&&route===selectionRequest;
  const before=await adapter.detectSelection(),clip=before.supported[0];if(!clip)throw new Error('Select a compatible clip');
  if(!current())return false;
  const name=await interaction.prompt('Preset name','My StateMotion preset');if(!name?.trim()||!current())return false;
  if(!(await adapter.detectSelection()).supported.some(c=>c.clipId===clip.clipId&&c.effectId===clip.effectId))throw new Error('Selection changed');
  const preset=buildUserPresetFromConfig(await adapter.readState(clip),await adapter.getContract(clip));
  if(!current())return false;
  await repo.create({...preset,name:name.trim()});record({applied:[clip.clipId],failed:[],skipped:[],reasons:{}},'Capture preset','saved');
  return true;
 };
 const inspector=new InspectorView(adapter,{onBrowsePresets:()=>{libraryView.selectEffectMode();return selectTab(0);},promptName:initial=>interaction.prompt('Preset name',initial),confirmRemoval:()=>interaction.confirm('Remove StateMotion from selected clips?'),confirmReset:()=>interaction.confirm('Reset StateMotion parameters on selected compatible clips to defaults?'),onOperation:report=>record(report,'Inspector')});inspector.setRepository(repo);
 const libraryView=new LibraryView(repo,getLibrary,{
  onCapture:capture,
  onChooseKeyframe:async preset=>{
   chosenKeyframePreset=preset;
   await selectTab(tabs.findIndex(tab=>tab.id==='timeline'));
  },
  getSelectionCount:async()=>{const selection=await adapter.detectSelection();return selection.supported.length+selection.unsupported.length;},
  showSelectionStrip:false,
  onCollection:async()=>{
   const name=await interaction.prompt('Collection name');
   if(name?.trim())await repo.updateLibrary(lib=>createCollection(lib,collectionId('col'),name.trim()));
  },
  getSelectionSnapshot:async()=>{
   const request=++contextRequest;
   try{
    const detection=await adapter.detectSelection();
    void reflectSelection(detection,request);
    return [...new Set([...detection.supported,...detection.unsupported].map(clip=>clip.clipId))];
   }catch(error){unavailableContext(request);throw error;}
  },
  onApply:async(preset,selectionClipIds)=>{
   const report=await adapter.applyPresetToSelection(preset,selectionClipIds);
   if(report.applied.length){
    inspector.setLastPreset(preset);
    if(supportsKeyframePreset(preset))chosenKeyframePreset=preset;
    try{await repo.updateLibrary(library=>({...library,recentlyUsed:[preset.presetId,...library.recentlyUsed.filter(id=>id!==preset.presetId)].slice(0,12)}));}
    catch{report.warning='Applied, but recent history could not be saved.';}
   }
   record(report,'Apply '+preset.name);
   return report;
  },
  onToggleFavorite:async id=>{await repo.updateLibrary(library=>toggleFavorite(library,id));},
 });
 const manage=new ManageView(repo,getLibrary,()=>{},interaction,capture);
 const diagnostics=new DiagnosticsView(()=>({...diagnostic}));
 const license=new LicenseCenterView(licenseController,message=>interaction.confirm(message));
 const tabBar=el('div',{class:'sm-tabs',role:'tablist','aria-label':'StateMotion views'}),views=el('div',{class:'sm-view'});
 const menu=el('button',{class:'sm-menu',text:'☰','aria-label':'Panel options','aria-expanded':'false'});
 const expand=(open:boolean)=>{
  app.setAttribute('data-options',String(open));
  menu.setAttribute('aria-expanded',String(open));
 };
 menu.addEventListener('click',()=>expand(menu.getAttribute('aria-expanded')!=='true'));
 app.append(el('div',{class:'sm-navigation'},[tabBar,menu]),header,globalResult,views);
 const router=new ViewRouter(views,()=>{diagnostic.lastErrorCode='ViewLoadFailed';});
 const tabs:Array<{id:string;label:string;independent?:boolean;render:(target:HTMLElement)=>void|Promise<void>}>=[{id:'library',label:'Presets',independent:true,render:(target:HTMLElement)=>libraryView.render(target)},
  {id:'inspector',label:'Manage',render:(target:HTMLElement)=>inspector.render(target)},
  {id:'curves',label:'Curves',independent:true,render:(target:HTMLElement)=>{
   advancedEditor=mountAdvancedCurveEditor(target,{initial:curve,onChange:doc=>{curve=doc;},onBake:async doc=>{
    curve=doc;await selectTab(tabs.findIndex(t=>t.id==='timeline'));
   }});
  }},
  {id:'timeline',label:'Timeline',independent:true,render:(target:HTMLElement)=>{
   const library=el('button',{class:'sm-btn secondary',text:'Choose native preset','data-action':'choose-keyframe-preset'});
   library.addEventListener('click',async()=>{libraryView.selectKeyframeMode();await selectTab(0);});
   target.append(el('div',{class:'sm-timeline-head'},[el('strong',{text:'Native Premiere keyframes'}),library]));
   nativeBake=mountNativeBakePanel(target,{getPreset:()=>chosenKeyframePreset,getCurve:()=>curve,adapter:sessionBake});
  }},
  {id:'manage',label:'Organize',independent:true,render:(target:HTMLElement)=>manage.render(target)},
  {id:'diagnostics',label:'About',render:(target:HTMLElement)=>diagnostics.render(target)},
  {id:'license',label:'License',independent:true,render:(target:HTMLElement)=>license.render(target)}];
 const buttons:HTMLButtonElement[]=[];
 const selectTab=async(index:number):Promise<void>=>{
  if(!active||!tabs[index])return;
  activeTab=index;
  app.setAttribute('data-view',tabs[index].id);
  expand(false);
  invalidateContext();
  inspector.dispose();libraryView.dispose();license.dispose();
  advancedEditor?.dispose();advancedEditor=undefined;nativeBake?.dispose();nativeBake=undefined;
  const request=++selectionRequest;
  buttons.forEach((button,i)=>{button.setAttribute('aria-selected',String(i===index));button.tabIndex=i===index?0:-1;});
  await router.show(async target=>{
   target.id='sm-panel-'+tabs[index].id;target.setAttribute('aria-labelledby','sm-tab-'+tabs[index].id);
   // Independent browsing, curves, licensing and library organization do
   // not implicitly query Premiere selection; explicit refresh, an actual
   // preset operation or a primary-view host selection event may do so.
   if(!tabs[index].independent){
    const context=refreshContext();
    if(tabs[index].id==='diagnostics')await context;
   }
   if(active&&request===selectionRequest)await tabs[index].render(target);
  });
 };
 tabs.forEach((tab,index)=>{
  const button=el('button',{class:'sm-tab',role:'tab',id:'sm-tab-'+tab.id,'data-tab':tab.id,'data-primary':String(index<2),'aria-controls':'sm-panel-'+tab.id,text:tab.label});
  button.addEventListener('click',()=>selectTab(index));
  button.addEventListener('keydown',event=>{let next=index;if(event.key==='ArrowRight')next=(index+1)%tabs.length;else if(event.key==='ArrowLeft')next=(index+tabs.length-1)%tabs.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=tabs.length-1;else return;event.preventDefault();const pending=selectTab(next);buttons[next].focus();return pending;});
  buttons.push(button);tabBar.append(button);
 });
 refreshButton.addEventListener('click',async()=>{
  if(tabs[activeTab].id==='inspector'||tabs[activeTab].id==='diagnostics')await selectTab(activeTab);else await refreshContext();
 });
 editSelection.addEventListener('click',()=>selectTab(1));
 let unsubscribe:(()=>void)|undefined;
 try{unsubscribe=adapter.watchChanges?.(()=>{
  if(!active)return;
  invalidateContext();
  if(activeTab>=2)return;
  selectionBadge.setAttribute('data-state','checking');
  selectionBadge.textContent='Checking video selection.';
  contextTimer=setTimeout(()=>{if(active&&activeTab<2)void refreshContext();},150);
 });}catch{/* Manual refresh remains available on older Premiere releases. */}
 activePanels.set(app,()=>{
  active=false;++contextRequest;++selectionRequest;clearTimeout(contextTimer);unsubscribe?.();
  inspector.dispose();libraryView.dispose();license.dispose();advancedEditor?.dispose();nativeBake?.dispose();
 });
 await selectTab(0);
}
