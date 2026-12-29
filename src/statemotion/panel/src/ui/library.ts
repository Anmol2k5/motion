import {MotionPreview} from './motionPreview.ts';
import {el,clear,svgFromString} from './components.ts';
import {OperationStatus} from './operationStatus.ts';
import {buildLibraryViewModel,type LibraryViewState} from '../domain/libraryModel.ts';
import {FilterKind,SortKind} from '../domain/search.ts';
import {canonicalDefault} from '../domain/parameterValues.ts';
import {ProgressMode} from '../../../../../shared/generated/parameterIds.ts';
import {supportsKeyframePreset} from '../domain/keyframeCompatibility.ts';
import {renderPreviewSvg,renderTileSvg} from '../preview/previewCard.ts';
import type {PresetRepository,LibraryModel} from '../domain/presetStorage.ts';
import type {StateMotionPreset} from '../domain/presetSchema.ts';
import type {ApplyReport} from '../host/premiereAdapter.ts';

export interface LibraryCallbacks {
 onCollection?:()=>Promise<void>;
 onCapture?:()=>Promise<boolean|void>;
 onChooseKeyframe?:(preset:StateMotionPreset)=>void|Promise<void>;
 onApply:(preset:StateMotionPreset,selectionClipIds?:string[])=>void|Promise<void|ApplyReport>;
 onToggleFavorite:(id:string)=>void|Promise<void>;
 getSelectionCount:()=>number|Promise<number>;
 // New host integrations capture exact video ids before submitting a preset.
 // Legacy callers can continue to supply an uncoupled count only.
 getSelectionSnapshot?:()=>string[]|Promise<string[]>;
 // Full production shell may expose this selection information in its header.
 showSelectionStrip?:boolean;
}

function opacity(preset:StateMotionPreset,state:'a'|'b'):number|undefined{
 const id='transform.opacity.'+state,value=preset.parameters[id]??canonicalDefault(id);
 return typeof value==='number'&&Number.isFinite(value)?value:undefined;
}
function motionLabel(preset:StateMotionPreset):string|undefined{
 const mode=preset.parameters['transition.mode']??canonicalDefault('transition.mode');
 // A hold/manual/ping-pong mode doesn't guarantee disappearance at its end.
 if(mode!==ProgressMode.AToB&&mode!==ProgressMode.BToA)return;
 const reversed=mode===ProgressMode.BToA;
 const a=opacity(preset,reversed?'b':'a'),b=opacity(preset,reversed?'a':'b');
 if(a===undefined||b===undefined)return;
 if(a>0&&b===0)return 'Fade out';
 if(a===0&&b>0)return 'Fade in';
}
// Search intent aliases are derived from real A/B opacity and used for filtering
// only; persisted preset tags, values, names and object identity stay unchanged.
function discoveryPreset(preset:StateMotionPreset,query:string):StateMotionPreset{
 const q=query.trim().toLowerCase(),label=motionLabel(preset);
 if(preset.category==='Picture in Picture'&&q){
  const point=preset.parameters['transform.position.b'];
  if(typeof point==='object'){
   const side=point.x<.5?'left':'right';
   const row=point.y<.5?'upper':'lower';
   const shape=preset.parameters['crop.cornerRadius.b']===1?'circle':'round';
   const words=['pip',row,row==='upper'?'top':'bottom',side,shape,shape==='circle'?'circular':'rounded',...preset.name.toLowerCase().split(' ')];
   if(q.split(/[\s-]+/).every(part=>words.includes(part)))return {...preset,tags:[...preset.tags,q]};
  }
 }
 if(!label||q.length<3)return preset;
 const aliases=label==='Fade out'?['disappear','vanish','fade out']:['appear','reveal','fade in'];
 if(!aliases.some(alias=>alias.startsWith(q)))return preset;
 return {...preset,tags:[...preset.tags,q]};
}

export class LibraryView {
 private view:LibraryViewState={query:'',filter:FilterKind.All,sort:SortKind.AZ};
 private preview=new MotionPreview();
 private tileSize=102;
 private resized=false;
 private keyframeMode=false;
 private filtersVisible=true;
 private selectedId?:string;
 private listMode=false;
 private collapsed=new Set<string>();
 private generation=0;
 constructor(private repo:PresetRepository,private getLibrary:()=>LibraryModel,private cb:LibraryCallbacks){}
 setContainer(_container:HTMLElement){}
 selectKeyframeMode(){
  if(!this.cb.onChooseKeyframe)return;
  this.keyframeMode=true;this.view={...this.view,query:'',filter:FilterKind.All,category:undefined,collectionId:undefined};
 }
 selectEffectMode(){
  this.keyframeMode=false;this.view={...this.view,query:'',filter:FilterKind.All,category:undefined,collectionId:undefined};
 }
 dispose(){++this.generation;this.preview.stop();}
 private async currentSelection():Promise<{count:number;ids?:string[]}>{
  if(this.cb.getSelectionSnapshot){
   const raw=await this.cb.getSelectionSnapshot();
   if(!Array.isArray(raw)||raw.some(id=>typeof id!=='string'||!id.trim()))throw Error('Invalid selected video clips');
   const ids=[...new Set(raw)];
   return {count:ids.length,ids};
  }
  const count=await this.cb.getSelectionCount();
  if(!Number.isInteger(count)||count<0)throw Error('Invalid selected video clip count');
  return {count};
 }
 async render(container:HTMLElement):Promise<void>{
  this.preview.stop();
  const generation=++this.generation;clear(container);
  const status=new OperationStatus(container),grid=el('div',{class:'sm-results'}),chips=el('div',{class:'sm-filters'}),heading=el('strong',{class:'sm-current'});
  const total=el('small',{class:'sm-presets-count','aria-live':'polite'});
  const selectionStatus=el('small',{class:'sm-selection-status',role:'status','aria-live':'polite','data-state':'idle',text:'Select video clips in Premiere, then click a preset.'});
  const refreshSelection=el('button',{class:'sm-btn secondary sm-quick-action',type:'button','aria-label':'Check selected video clips',text:'Check selection'});
  const selectionStrip=el('div',{class:'sm-selection-strip'},[selectionStatus,refreshSelection]);
  if(this.cb.showSelectionStrip===false)selectionStrip.style.display='none';
  const showSelection=(count?:number,failed=false)=>{
   selectionStatus.setAttribute('data-state',failed?'unknown':count===undefined?'idle':count?'ready':'empty');
   selectionStatus.textContent=failed?'Could not read video selection. Select clips and try again.':
    count===undefined?'Select video clips in Premiere, then click a preset.':
    count?('Last check: '+count+' video '+(count===1?'clip':'clips')+'. Rechecked on apply.'):
    'No selected video clips at last check. Select a video clip before applying.';
  };
  const search=el('input',{class:'sm-search',type:'search',value:this.view.query,'aria-label':'Search presets',placeholder:'Search presets…'});
  const sort=el('select',{'aria-label':'Sort presets',class:'sm-select'});
  for(const [label,value] of [['A-Z',SortKind.AZ],['Newest',SortKind.Newest],['Recently used',SortKind.RecentlyUsed]])sort.append(el('option',{text:label,value}));sort.value=this.view.sort;
  let refreshId=0;
  let loaded:StateMotionPreset[]|undefined;
  const size=el('input',{type:'range',min:'78',max:'222',step:'8',value:String(this.tileSize),'aria-label':'Thumbnail size'});
  if(this.resized)grid.setAttribute('data-sized','true');
  const sizeCard=(card:HTMLElement)=>{
   card.style.flexBasis=this.tileSize+'px';
   card.style.maxWidth=(this.tileSize*1.95)+'px';
  };
  size.addEventListener('input',()=>{
   this.tileSize=Number(size.value);this.resized=true;grid.setAttribute("data-sized","true");
   if(!this.listMode)for(const card of grid.querySelectorAll<HTMLElement>('.sm-card'))sizeCard(card);
  });
  const resetQuery=(query='')=>{
   this.view={...this.view,query,filter:FilterKind.All,category:undefined,collectionId:undefined};
   search.value=query;
   return refresh();
  };
  const refresh=async()=>{
   const request=++refreshId;
   try{
    const source=loaded??await this.repo.list();if(generation!==this.generation||request!==refreshId)return;
    loaded=source;
    const modeAtRender=this.keyframeMode;
    const available=modeAtRender?source.filter(supportsKeyframePreset):source;
    // Display folders only. The adapter always receives the unchanged original.
    const folders:Record<string,string>={Camera:'Ken Burns',Screen:'Screen Recording',Titles:'Graphics',Custom:'Graphics',Layout:'Graphics',Focus:'Zooms',Slides:'Reveals',Entrances:'Graphics',Exits:'Graphics'};
    const all=available.map(p=>p.presetId.startsWith('bundled-')&&Object.prototype.hasOwnProperty.call(folders,p.category)
     ?{...p,category:folders[p.category],tags:[...p.tags,p.category]}:p);
    const lib=this.getLibrary();
    if((this.view.filter===FilterKind.Collection&&!lib.collections[this.view.collectionId??''])||
       (this.view.filter===FilterKind.Category&&!all.some(p=>p.category===this.view.category))){
     this.view={...this.view,filter:FilterKind.All,category:undefined,collectionId:undefined};
    }
    const originals=new Map(available.map(p=>[p.presetId,p]));
    const model=buildLibraryViewModel(all.map(p=>discoveryPreset(p,this.view.query)),lib,this.view,[...new Set(all.map(p=>p.category))]);
    const results=model.presets;
    total.textContent=results.length===all.length?all.length+' presets':results.length+' of '+all.length+' presets';
    const titles:Partial<Record<FilterKind,string>>={
     [FilterKind.All]:'All Presets',[FilterKind.User]:'User Presets',[FilterKind.Favorites]:'Favorites',
     [FilterKind.Category]:this.view.category,[FilterKind.Collection]:lib.collections[this.view.collectionId??'']?.name
    };
    heading.textContent=titles[this.view.filter]??'All Presets';
    resultCount.textContent=' · '+results.length;
    this.preview.stop();
    clear(grid);clear(chips);
    grid.scrollTop=0;
    const chip=(text:string,filter:FilterKind,count:number,category?:string,collectionId?:string)=>{
     const active=this.view.filter===filter&&this.view.category===category&&this.view.collectionId===collectionId;

     const button=el('button',{class:'sm-chip','aria-pressed':String(active),'aria-label':text},[
      el('span',{text}),el('small',{text:String(count)}),
     ]);
     button.addEventListener('click',()=>{this.view={...this.view,filter,category,collectionId};return refresh();});chips.append(button);
    };
    const section=(title:string)=>{
     const header=el('div',{class:'sm-header'});
     const fold=el('button',{text:title,'aria-expanded':String(!this.collapsed.has('rail:'+title))});
     fold.addEventListener('click',()=>{
      if(this.collapsed.has('rail:'+title))this.collapsed.delete('rail:'+title);else this.collapsed.add('rail:'+title);
      return refresh();
     });
     header.append(fold);chips.append(header);
     return header;
    };
    section('Library');
    if(!this.collapsed.has('rail:Library')){
     chip('All Presets',FilterKind.All,all.length);
     chip('Favorites',FilterKind.Favorites,all.filter(p=>model.favoriteIds.has(p.presetId)).length);
     chip('User Presets',FilterKind.User,all.filter(p=>p.presetId.startsWith('user-')).length);
    }
    const collectionHeader=section('Collections');
    if(this.cb.onCollection){
     const add=el('button',{text:'+','aria-label':'New collection'});
     add.addEventListener('click',()=>status.run(async()=>{await this.cb.onCollection!();this.collapsed.delete('rail:Collections');await refresh();}));
     collectionHeader.append(add);
    }
    if(!this.collapsed.has('rail:Collections')){
     const counts=new Map<string,number>();
     for(const p of all)counts.set(p.category,(counts.get(p.category)??0)+1);
     for(const category of [...counts.keys()].sort((a,b)=>a.localeCompare(b))){
      if(counts.has(category))chip(category,FilterKind.Category,counts.get(category)!,category);
     }

     for(const id of lib.collectionIds){
      const collection=lib.collections[id];
      if(!collection)continue;
      chip(collection.name,FilterKind.Collection,collection.presetIds.filter(presetId=>originals.has(presetId)).length,undefined,id);
     }
    }
    const groups=new Map<string,StateMotionPreset[]>();
    for(const preset of results){
     // Search always reveals results, even if a matching section was collapsed.
     // Chronological sorts also stay global across categories.
     const key=this.view.sort===SortKind.AZ&&!this.listMode&&this.view.filter!==FilterKind.Category&&!this.view.query.trim()?preset.category:'';
     if(!groups.has(key))groups.set(key,[]);
     groups.get(key)!.push(preset);
    }
    for(const [category,presets] of [...groups].sort(([a],[b])=>a.localeCompare(b))){
     const items=el('div',{class:this.listMode?'sm-list':'sm-grid'});
     if(category){
      const section=el('button',{class:'sm-group'});
      const update=()=>{
       const open=!this.collapsed.has(category);
       section.setAttribute('aria-expanded',String(open));
       section.textContent=(open?'▾  ':'▸  ')+category+' · '+presets.length;
       if(!open)this.preview.stop();
       items.style.display=open?'flex':'none';
      };
      section.addEventListener('click',()=>{
       if(this.collapsed.has(category))this.collapsed.delete(category);else this.collapsed.add(category);
       update();
      });
      update();grid.append(section);
     }
     grid.append(items);
     for(const display of presets){
      const preset=originals.get(display.presetId)!;
      const svg=svgFromString(this.listMode?renderPreviewSvg(preset):renderTileSvg(preset));
      const tile=el('div',{class:'sm-card-preview'},[svg]);
      const label=motionLabel(preset);
      const metadata=el('div',{class:'sm-card-meta'},[
       el('div',{class:'sm-card-name',text:preset.name}),
       el('div',{class:'sm-card-cat',text:preset.category+(label?' · '+label:'')}),
       el('small',{class:'sm-apply-label',text:modeAtRender?'Review keyframes':'Apply preset','aria-hidden':'true'}),
      ]);
      const card=el('div',{class:'sm-card',tabindex:'0',role:'button','aria-label':preset.name,'data-selected':String(this.selectedId===preset.presetId),title:preset.name+' — '+preset.description},[tile,metadata]);
      if(!this.listMode)sizeCard(card);
      const current=()=>generation===this.generation&&request===refreshId&&modeAtRender===this.keyframeMode;
      const apply=()=>{
       if(!current())return;
       return status.run(async()=>{
        if(!current())return;
        this.preview.stop();
        this.selectedId=preset.presetId;
        for(const item of grid.querySelectorAll('.sm-card'))item.setAttribute('data-selected',String(item===card));
        if(modeAtRender&&this.cb.onChooseKeyframe){await this.cb.onChooseKeyframe(preset);status.element.textContent='Preset selected for keyframe review.';return;}
        let snapshot:{count:number;ids?:string[]};
        try{snapshot=await this.currentSelection();}catch{if(current()){showSelection(undefined,true);status.element.textContent='Could not read video selection. Select clips and try again.';}return;}
        if(!current()){status.element.textContent='Preset selection changed; apply again from the current library.';return;}
        showSelection(snapshot.count);
        if(snapshot.count<=0){status.element.textContent='Select a video clip before applying a preset.';return;}
        // The same freshly read ids are sent to the native adapter so a different
        // timeline selection cannot redirect this action after the async lookup.
        const report=await this.cb.onApply(preset,snapshot.ids);
        if(report){
         const detail=report.failed.length?report.reasons[report.failed[0]]:'';
         status.element.textContent=`${report.applied.length} applied, ${report.failed.length} failed, ${report.skipped.length} skipped. ${detail||report.warning||''}`.trim();
        }
        else status.element.textContent='Preset request completed. No host result returned.';
       });
      };
      card.addEventListener('click',apply);card.addEventListener('keydown',event=>{if(event.target===card&&(event.key==='Enter'||event.key===' ')){event.preventDefault();return apply();}});
      const preview=this.preview.controls(svg,preset,!this.listMode);
      const favorite=el('button',{class:'sm-fav',text:model.favoriteIds.has(preset.presetId)?'★':'☆','aria-label':'Favorite '+preset.name});
      favorite.addEventListener('click',event=>{event.stopPropagation();if(!current())return;return status.run(async()=>{await this.cb.onToggleFavorite(preset.presetId);await refresh();});});favorite.setAttribute('aria-pressed',String(model.favoriteIds.has(preset.presetId)));
      card.append(preview.controls,el('div',{class:'sm-card-actions'},[preview.button,favorite]));items.append(card);
     }
    }
    if(!results.length){
     const empty=el('div',{class:'sm-empty-library'},[el('p',{text:'No presets match this filter.'})]);
     const clearSearch=el('button',{class:'sm-btn secondary',text:'Show all presets',type:'button'});
     clearSearch.addEventListener('click',()=>resetQuery());empty.append(clearSearch);grid.append(empty);
    }
   }catch{if(request===refreshId&&generation===this.generation)status.element.textContent='Presets could not be loaded. Try opening Library again.';}
  };
  search.addEventListener('input',()=>{this.view.query=search.value;return refresh();});
  sort.addEventListener('change',()=>{this.view.sort=sort.value as SortKind;return refresh();});
  refreshSelection.addEventListener('click',()=>status.run(async()=>{
   const request=refreshId;
   if(this.keyframeMode||generation!==this.generation)return;
   try{
    const snapshot=await this.currentSelection();
    if(generation!==this.generation||request!==refreshId||this.keyframeMode)return;
    showSelection(snapshot.count);status.element.textContent=snapshot.count?'Selection checked. Choose a preset to apply.':'Select a video clip before applying a preset.';
   }catch{
    if(generation===this.generation&&request===refreshId&&!this.keyframeMode){showSelection(undefined,true);status.element.textContent='Could not read video selection. Select clips and try again.';}
   }
  }));
  const toggle=el('button',{class:'sm-btn secondary',text:this.listMode?'Grid':'List','aria-label':'Toggle grid/list'});toggle.addEventListener('click',()=>{this.listMode=!this.listMode;toggle.textContent=this.listMode?'Grid':'List';return refresh();});

  const filters=el('button',{class:'sm-btn secondary',text:'◧','aria-expanded':String(this.filtersVisible),'aria-label':'Toggle library filters'});
  const sidebar=el('div',{class:'sm-sidebar'},[el('div',{class:'sm-search-row'},[filters,search]),chips]);
  const browser=el('div',{class:'sm-browser'});
  const showFilters=()=>{
   chips.style.display=this.filtersVisible?'':'none';
   if(this.filtersVisible)browser.classList.remove('sm-library-collapsed');else browser.classList.add('sm-library-collapsed');
   filters.setAttribute('aria-expanded',String(this.filtersVisible));
  };
  filters.addEventListener('click',()=>{this.filtersVisible=!this.filtersVisible;showFilters();});
  const modeBar=el('div',{class:'sm-mode-bar','aria-label':'Animation mode'});
  const explanation=el('small',{class:'sm-mode-detail'});
  if(this.cb.onChooseKeyframe){
   const effect=el('button',{text:'StateMotion effect',class:'sm-mode-btn','aria-pressed':String(!this.keyframeMode),'data-mode':'effect'});
   const keys=el('button',{text:'Native keyframes',class:'sm-mode-btn','aria-pressed':String(this.keyframeMode),'data-mode':'keys'});
   const update=()=>{
    browser.setAttribute("data-keyframes",String(this.keyframeMode));
    effect.setAttribute('aria-pressed',String(!this.keyframeMode));keys.setAttribute('aria-pressed',String(this.keyframeMode));
    selectionStrip.style.display=this.keyframeMode||this.cb.showSelectionStrip===false?'none':'';
    explanation.textContent=this.keyframeMode?'Compatible transform and opacity presets · Review on the Timeline tab before writing Premiere keyframes.':'Keyframe-free animation · Click a card to apply to selected video clips. Requires StateMotion effect.';
   };
   const setMode=(keyframe:boolean)=>{status.element.textContent='';this.keyframeMode=keyframe;this.view={...this.view,filter:FilterKind.All,category:undefined,collectionId:undefined};showSelection();update();return refresh();};
   effect.addEventListener('click',()=>setMode(false));keys.addEventListener('click',()=>setMode(true));
   modeBar.append(effect,keys,explanation);update();
  }
  const discover=el('button',{class:'sm-btn secondary sm-quick-action',type:'button','aria-label':'Find disappearance presets',text:'Disappear'});
  discover.addEventListener('click',()=>resetQuery('disappear'));
  const allPresets=el('button',{class:'sm-btn secondary sm-quick-action',type:'button','aria-label':'Clear filters and search',text:'Show all'});
  allPresets.addEventListener('click',()=>resetQuery());
  const resultCount=el('small',{class:'sm-match-count'});
  const toolbar=el('div',{class:'sm-toolbar'},[heading,resultCount,sort]);
  const options=el('div',{class:'sm-library-options'},[total,toggle,discover,allPresets]);
  if(this.cb.onCapture){
   const capture=el('button',{class:'sm-btn secondary','data-action':'capture-preset',text:'+ New Preset'});
   capture.addEventListener('click',()=>status.run(async()=>{
    if(generation!==this.generation)return;
    const result=await this.cb.onCapture!();
    if(generation!==this.generation)return;
    if(result===false){status.element.textContent='Preset capture canceled.';return;}
    const receipt=result===true?'Preset captured.':'Capture request completed.';
    status.element.textContent=receipt;
    loaded=undefined;await refresh();
    if(generation===this.generation&&status.element.textContent?.startsWith('Presets could not be loaded.'))status.element.textContent=receipt+' The preset list could not refresh. Reopen Library.';
   }));
   toolbar.append(capture);
  }
  const footer=el('div',{class:'sm-size'},[el('small',{text:'▦',title:'Thumbnail size'}),size]);
  browser.append(sidebar,el('div',{class:'sm-catalog'},[toolbar,selectionStrip,status.element,grid,footer]));
  if(this.cb.onChooseKeyframe)container.append(modeBar);
  container.append(options,browser);showFilters();
  await refresh();
  for(const warning of this.repo.getWarnings?.()??[])container.append(el('p',{class:'sm-warn',text:warning}));
 }
}
