import {MotionPreview} from './motionPreview.ts';
import {el,clear,svgFromString} from './components.ts';
import {OperationStatus} from './operationStatus.ts';
import {CATEGORIES} from '../starter/bundledPresets.ts';
import {buildLibraryViewModel,type LibraryViewState} from '../domain/libraryModel.ts';
import {FilterKind,SortKind} from '../domain/search.ts';
import {supportsKeyframePreset} from '../domain/keyframeCompatibility.ts';
import {renderPreviewSvg} from '../preview/previewCard.ts';
import type {PresetRepository,LibraryModel} from '../domain/presetStorage.ts';
import type {StateMotionPreset} from '../domain/presetSchema.ts';
import type {ApplyReport} from '../host/premiereAdapter.ts';
export interface LibraryCallbacks {
 onCapture?:()=>Promise<void>;
 onChooseKeyframe?:(preset:StateMotionPreset)=>void|Promise<void>;
 onApply:(preset:StateMotionPreset)=>void|Promise<void|ApplyReport>;
 onToggleFavorite:(id:string)=>void|Promise<void>;
 getSelectionCount:()=>number|Promise<number>;
}
export class LibraryView {
 private view:LibraryViewState={query:'',filter:FilterKind.All,sort:SortKind.AZ};
 private preview=new MotionPreview();
 private tileSize=102;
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
  this.keyframeMode=true;this.view={...this.view,filter:FilterKind.All,category:undefined,collectionId:undefined};
 }
 dispose(){++this.generation;this.preview.stop();}
 async render(container:HTMLElement):Promise<void>{
  this.preview.stop();
  const generation=++this.generation;clear(container);
  const status=new OperationStatus(container),grid=el('div',{class:'sm-results'}),chips=el('div',{class:'sm-filters'}),heading=el('strong',{class:'sm-current'});
  const search=el('input',{class:'sm-search',type:'search',value:this.view.query,'aria-label':'Search presets',placeholder:'Search presets'});
  const sort=el('select',{'aria-label':'Sort presets',class:'sm-select'});
  for(const [label,value] of [['A–Z',SortKind.AZ],['Newest',SortKind.Newest],['Recently used',SortKind.RecentlyUsed]])sort.append(el('option',{text:label,value}));sort.value=this.view.sort;
  let refreshId=0;
  let loaded:StateMotionPreset[]|undefined;
  const size=el('input',{type:'range',min:'78',max:'222',step:'8',value:String(this.tileSize),'aria-label':'Thumbnail size'});
  const sizeCard=(card:HTMLElement)=>{card.style.flexBasis=this.tileSize+'px';};
  size.addEventListener('input',()=>{
   this.tileSize=Number(size.value);
   for(const card of grid.querySelectorAll<HTMLElement>('.sm-grid .sm-card'))sizeCard(card);
  });
  const refresh=async()=>{
   const request=++refreshId;
   try{
    const source=loaded??await this.repo.list();if(generation!==this.generation||request!==refreshId)return;
    loaded=source;
    const modeAtRender=this.keyframeMode;
    const all=modeAtRender?source.filter(supportsKeyframePreset):source;
    const lib=this.getLibrary(),model=buildLibraryViewModel(all,lib,this.view,CATEGORIES);
    this.preview.stop();
    clear(grid);clear(chips);
    const chip=(text:string,filter:FilterKind,count:number,category?:string,collectionId?:string)=>{
     const active=this.view.filter===filter&&this.view.category===category&&this.view.collectionId===collectionId;
     if(active)heading.textContent=text+' · '+model.presets.length;
     const button=el('button',{class:'sm-chip','aria-pressed':String(active),'aria-label':text},[
      el('span',{text}),el('small',{text:String(count)}),
     ]);
     button.addEventListener('click',()=>{this.view={...this.view,filter,category,collectionId};return refresh();});chips.append(button);
    };
    chips.append(el('div',{class:'sm-header',text:'Library'}));
    chip('All Presets',FilterKind.All,all.length);
    chip('Favorites',FilterKind.Favorites,all.filter(p=>model.favoriteIds.has(p.presetId)).length);
    chip('User Presets',FilterKind.User,all.filter(p=>p.presetId.startsWith('user-')).length);
    chips.append(el('div',{class:'sm-header',text:'Categories'}));
    const counts=new Map<string,number>();
    for(const p of all)counts.set(p.category,(counts.get(p.category)??0)+1);
    for(const category of new Set([...CATEGORIES,...counts.keys()])){
     if(counts.has(category))chip(category,FilterKind.Category,counts.get(category)!,category);
    }
    if(lib.collectionIds.length)chips.append(el('div',{class:'sm-header',text:'Collections'}));
    for(const id of lib.collectionIds){
     const collection=lib.collections[id];
     chip(collection.name,FilterKind.Collection,collection.presetIds.length,undefined,id);
    }
    const groups=new Map<string,StateMotionPreset[]>();
    for(const preset of model.presets){
     // Keep chronological sorts global across categories.
     const key=this.view.sort===SortKind.AZ&&!this.listMode?preset.category:'';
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
     for(const preset of presets){
     const svg=svgFromString(renderPreviewSvg(preset));
     const card=el('div',{class:'sm-card',tabindex:'0',role:'button','aria-label':preset.name,'data-selected':String(this.selectedId===preset.presetId),title:preset.name},[svg,el('div',{class:'sm-card-name',text:preset.name}),el('div',{class:'sm-card-cat',text:preset.category})]);
     if(!this.listMode)sizeCard(card);
     const apply=()=>status.run(async()=>{
      const current=()=>generation===this.generation&&request===refreshId&&modeAtRender===this.keyframeMode;
      if(!current())return;
      this.selectedId=preset.presetId;
      for(const item of grid.querySelectorAll('.sm-card'))item.setAttribute('data-selected',String(item===card));
      if(modeAtRender&&this.cb.onChooseKeyframe){await this.cb.onChooseKeyframe(preset);status.element.textContent='Preset selected for keyframe review.';return;}
      const count=await this.cb.getSelectionCount();
      if(!current()){status.element.textContent='Preset selection changed; apply again from the current library.';return;}
      if(count<=0){status.element.textContent='Select a video clip before applying a preset.';return;}
      const report=await this.cb.onApply(preset);
      if(report){
       const detail=report.failed.length?report.reasons[report.failed[0]]:'';
       status.element.textContent=`${report.applied.length} applied, ${report.failed.length} failed, ${report.skipped.length} skipped. ${detail||report.warning||''}`.trim();
      }
     });
     card.addEventListener('click',apply);card.addEventListener('keydown',event=>{if(event.target===card&&(event.key==='Enter'||event.key===' ')){event.preventDefault();return apply();}});
     const preview=this.preview.controls(svg,preset);
     const favorite=el('button',{class:'sm-fav',text:model.favoriteIds.has(preset.presetId)?'★':'☆','aria-label':'Favorite '+preset.name});
     favorite.addEventListener('click',event=>{event.stopPropagation();return status.run(async()=>{await this.cb.onToggleFavorite(preset.presetId);await refresh();});});favorite.setAttribute('aria-pressed',String(model.favoriteIds.has(preset.presetId)));card.append(preview.controls,el('div',{class:'sm-card-actions'},[preview.button,favorite]));items.append(card);
     }
    }
    if(!model.presets.length)grid.append(el('p',{text:'No presets match this filter.'}));
   }catch{if(request===refreshId)status.element.textContent='Presets could not be loaded. Try opening Library again.';}
  };
  search.addEventListener('input',()=>{this.view.query=search.value;return refresh();});
  sort.addEventListener('change',()=>{this.view.sort=sort.value as SortKind;return refresh();});
  const toggle=el('button',{class:'sm-btn secondary',text:this.listMode?'Grid':'List','aria-label':'Toggle grid/list'});toggle.addEventListener('click',()=>{this.listMode=!this.listMode;toggle.textContent=this.listMode?'Grid':'List';return refresh();});
  const sidebar=el('div',{class:'sm-sidebar'},[search,chips]);
  const filters=el('button',{class:'sm-btn secondary',text:'Library','aria-expanded':String(this.filtersVisible),'aria-label':'Toggle library filters'});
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
    effect.setAttribute('aria-pressed',String(!this.keyframeMode));keys.setAttribute('aria-pressed',String(this.keyframeMode));
    explanation.textContent=this.keyframeMode?'Compatible transform and opacity presets · Review on the Timeline tab before writing Premiere keyframes.':'Keyframe-free animation · Requires the native StateMotion effect.';
   };
   const setMode=(keyframe:boolean)=>{status.element.textContent='';this.keyframeMode=keyframe;this.view={...this.view,filter:FilterKind.All,category:undefined,collectionId:undefined};update();return refresh();};
   effect.addEventListener('click',()=>setMode(false));keys.addEventListener('click',()=>setMode(true));
   modeBar.append(effect,keys,explanation);update();
  }
  const toolbar=el('div',{class:'sm-toolbar'},[heading,sort,toggle,filters]);
  if(this.cb.onCapture){
   const capture=el('button',{class:'sm-btn secondary',text:'+ New preset'});
   capture.addEventListener('click',()=>status.run(async()=>{
    await this.cb.onCapture!();loaded=undefined;await refresh();
   }));
   toolbar.append(capture);
  }
  const footer=el('div',{class:'sm-size'},[el('small',{text:'Thumbnail size'}),size]);
  browser.append(sidebar,el('div',{class:'sm-catalog'},[toolbar,status.element,grid,footer]));
  if(this.cb.onChooseKeyframe)container.append(modeBar);
  container.append(browser);showFilters();
  await refresh();
  for(const warning of this.repo.getWarnings?.()??[])container.append(el('p',{class:'sm-warn',text:warning}));
 }
}
