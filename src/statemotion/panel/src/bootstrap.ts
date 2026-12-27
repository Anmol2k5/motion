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
import type {PresetRepository,LibraryModel} from './domain/presetStorage.ts';
import type {PremiereAdapter,ApplyReport} from './host/premiereAdapter.ts';
import type {UserInteraction} from './host/userInteraction.ts';
export interface PanelDependencies {repo:PresetRepository;adapter:PremiereAdapter;interaction:UserInteraction;licenseController?:LicenseController;nativeBakeAdapter?:NativeBakeAdapter|null;}
export async function startPanel(app:HTMLElement,{repo,adapter,interaction,licenseController,nativeBakeAdapter}:PanelDependencies):Promise<void>{
 clear(app);await repo.init();await repo.installBundled(BUNDLED_PRESETS);
 let selectionCount=0,selectionRequest=0;
 let curve=linearCurve(),chosenKeyframePreset:StateMotionPreset|undefined;
 let advancedEditor:ReturnType<typeof mountAdvancedCurveEditor>|undefined;
 let nativeBake:ReturnType<typeof mountNativeBakePanel>|undefined;
 // Own the adapter for the panel session rather than for an individual tab.
 // Reviews remain view-scoped; only verified bake recovery receipts persist.
 let sessionBake=nativeBakeAdapter??null;
 if(nativeBakeAdapter===undefined)try{sessionBake=createNativeBakeAdapter()??null;}catch{/* Unsupported host remains unavailable. */}
 const diagnostic:DiagnosticInput={effectMatchName:EXPECTED_MATCH_NAME,selectionCount:0,contractStatus:'unknown',lastOperation:'none'};
 const record=(report:ApplyReport,label:string)=>{
  diagnostic.lastOperation=`${label}: ${report.applied.length} applied, ${report.failed.length} failed, ${report.skipped.length} skipped`;
  diagnostic.lastErrorCode=report.failed.length?'OperationFailed':null;
 };
 const getLibrary=()=>repo.getLibrary();
 const capture=async()=>{
  const before=await adapter.detectSelection(),clip=before.supported[0];if(!clip)throw new Error('Select a compatible clip');
  const name=await interaction.prompt('Preset name','My StateMotion preset');if(!name?.trim())return;
  if(!(await adapter.detectSelection()).supported.some(c=>c.clipId===clip.clipId))throw new Error('Selection changed');
  const preset=buildUserPresetFromConfig(await adapter.readState(clip),await adapter.getContract(clip));
  await repo.create({...preset,name:name.trim()});record({applied:[clip.clipId],failed:[],skipped:[],reasons:{}},'Capture preset');
 };
 const inspector=new InspectorView(adapter,{promptName:initial=>interaction.prompt('Preset name',initial),confirmRemoval:()=>interaction.confirm('Remove StateMotion from selected clips?'),confirmReset:()=>interaction.confirm('Reset StateMotion parameters on selected compatible clips to defaults?'),onOperation:report=>record(report,'Inspector')});inspector.setRepository(repo);
 const libraryView=new LibraryView(repo,getLibrary,{
  onCapture:capture,
  onChooseKeyframe:async preset=>{
   chosenKeyframePreset=preset;
   await selectTab(tabs.findIndex(tab=>tab.id==='timeline'));
  },
  getSelectionCount:async()=>{const selection=await adapter.detectSelection();return selection.supported.length+selection.unsupported.length;},
  onApply:async preset=>{
   const report=await adapter.applyPresetToSelection(preset);record(report,'Apply preset');
   if(report.applied.length){
    inspector.setLastPreset(preset);
    if(supportsKeyframePreset(preset))chosenKeyframePreset=preset;
    try{await repo.updateLibrary(library=>({...library,recentlyUsed:[preset.presetId,...library.recentlyUsed.filter(id=>id!==preset.presetId)].slice(0,12)}));}
    catch{diagnostic.lastErrorCode='StorageWriteFailed';report.warning='Applied, but recent history could not be saved.';}
   }
   return report;
  },
  onToggleFavorite:async id=>{await repo.updateLibrary(library=>toggleFavorite(library,id));},
 });
 const manage=new ManageView(repo,getLibrary,()=>{},interaction,capture);
 const diagnostics=new DiagnosticsView(()=>({...diagnostic}));
 const license=new LicenseCenterView(licenseController,message=>interaction.confirm(message));
 const tabBar=el('div',{class:'sm-tabs',role:'tablist','aria-label':'StateMotion views'}),views=el('div',{class:'sm-view'});app.append(tabBar,views);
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
  if(!tabs[index])return;
  inspector.dispose();libraryView.dispose();license.dispose();
  advancedEditor?.dispose();advancedEditor=undefined;nativeBake?.dispose();nativeBake=undefined;
  const request=++selectionRequest;
  buttons.forEach((button,i)=>{button.setAttribute('aria-selected',String(i===index));button.tabIndex=i===index?0:-1;});
  await router.show(async target=>{
   target.id='sm-panel-'+tabs[index].id;target.setAttribute('aria-labelledby','sm-tab-'+tabs[index].id);
   if(tabs[index].independent){await tabs[index].render(target);return;}
   try{
    const detection=await adapter.detectSelection(),clips=[...detection.supported,...detection.unsupported];
    const compatibility=clips.length?checkCompatibility(await adapter.getContract(clips[0])):null;
    if(request!==selectionRequest)return;
    selectionCount=clips.length;diagnostic.selectionCount=selectionCount;diagnostic.selectionStatus=selectionCount?`${selectionCount} clip(s)`:'none';
    diagnostic.contractStatus=compatibility?.level===CompatLevel.Ok?'compatible':compatibility?.level===CompatLevel.ReadOnly?'read-only':compatibility?'incompatible':'unknown';
   }catch{
    if(request!==selectionRequest)return;
    diagnostic.selectionCount=0;diagnostic.selectionStatus='unavailable';diagnostic.contractStatus='unknown';
   }
   if(request===selectionRequest)await tabs[index].render(target);
  });
 };
 tabs.forEach((tab,index)=>{
  const button=el('button',{class:'sm-tab',role:'tab',id:'sm-tab-'+tab.id,'data-tab':tab.id,'aria-controls':'sm-panel-'+tab.id,text:tab.label});
  button.addEventListener('click',()=>selectTab(index));
  button.addEventListener('keydown',event=>{let next=index;if(event.key==='ArrowRight')next=(index+1)%tabs.length;else if(event.key==='ArrowLeft')next=(index+tabs.length-1)%tabs.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=tabs.length-1;else return;event.preventDefault();buttons[next].focus();return selectTab(next);});
  buttons.push(button);tabBar.append(button);
 });
 await selectTab(0);
}
