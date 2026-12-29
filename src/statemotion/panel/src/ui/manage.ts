import {el,clear} from './components.ts';
import {OperationStatus} from './operationStatus.ts';
import {UxpUserInteraction,type UserInteraction} from '../host/userInteraction.ts';
import {newId} from '../domain/ids.ts';
import {createCollection,renameCollection,deleteCollection,addToCollection,removeFromCollection} from '../domain/collections.ts';
import type {PresetRepository,LibraryModel} from '../domain/presetStorage.ts';
export class ManageView {
 private generation=0;
 private notice='';
 private query='';
 constructor(private repo:PresetRepository,private getLibrary:()=>LibraryModel,private setLibrary:(lib:LibraryModel)=>void,private interaction:UserInteraction=new UxpUserInteraction(),private capture?:()=>Promise<boolean|void>){}
 setContainer(_container:HTMLElement){}
 async render(container:HTMLElement):Promise<void>{
  const generation=++this.generation;clear(container);
  const status=new OperationStatus(container);status.element.textContent=this.notice;container.append(status.element);
  let presets;
  try{presets=await this.repo.list();}catch{status.element.textContent='Presets could not be loaded.';return;}
  if(generation!==this.generation)return;
  const save=async(update:(current:LibraryModel)=>LibraryModel)=>{this.setLibrary(await this.repo.updateLibrary(update));};
  const button=(label:string,id:string,run:()=>Promise<void|boolean>,noticeForResult?:(result:void|boolean)=>string)=>{
   const element=el('button',{class:'sm-btn secondary',text:label,'data-action':id});
   element.addEventListener('click',()=>status.run(async()=>{const result=await run();this.notice=noticeForResult?noticeForResult(result):result===false?'Canceled.':'Saved.';await this.render(container);}));return element;
  };
  const capture=button('Capture selected clip','capture',async()=>this.capture?.(),result=>result===true?'Preset captured.':result===false?'Preset capture canceled.':'Capture request completed.');capture.disabled=!this.capture;
  const actions=el('div',{class:'sm-actionbar sm-organize-actions'},[
   button('Import preset','import',async()=>{const text=await this.interaction.importPreset();if(text===null)return false;await this.repo.import(text);}),
   capture,
   button('New collection','new-collection',async()=>{const name=await this.interaction.prompt('Collection name');if(name?.trim())await save(library=>createCollection(library,newId('col'),name.trim()));}),
  ]);
  if(this.interaction.importLibraryBackup&&this.interaction.exportLibraryBackup){
   actions.append(
    button('Backup library','backup',async()=>this.interaction.exportLibraryBackup!(await this.repo.exportLibraryBackup())),
    button('Merge backup','restore-backup',async()=>{
     const text=await this.interaction.importLibraryBackup!();if(text===null)return false;
     if(!await this.interaction.confirm('Merge this user library backup? Imported presets and collections will receive new IDs; existing presets are kept.'))return false;
     await this.repo.restoreLibraryBackup(text);
    })
   );
  }
  container.append(actions);
  container.append(el('h2',{text:'Collections'}));
  const library=this.getLibrary();
  for(const id of library.collectionIds){const collection=library.collections[id];
   container.append(el('div',{class:'sm-row'},[
    el('span',{text:collection.name}),
    button('Rename','collection-rename',async()=>{const name=await this.interaction.prompt('Rename collection',collection.name);if(name?.trim())await save(library=>renameCollection(library,id,name.trim()));}),
    button('Delete','collection-delete',async()=>{if(await this.interaction.confirm('Delete this collection? Presets are kept.'))await save(library=>deleteCollection(library,id));}),
   ]));
  }
  container.append(el('h2',{text:'Presets'}));
  const search=el('input',{class:'sm-search',type:'search','aria-label':'Search managed presets',value:this.query,placeholder:'Search name, category or tags'});
  const count=el('small',{class:'sm-managed-count'});
  container.append(search,count);
  const rows:{element:HTMLElement;text:string}[]=[];
  const filter=()=>{
   this.query=search.value;
   const q=this.query.trim().toLowerCase();let found=0;
   for(const item of rows){const visible=item.text.includes(q);item.element.style.display=visible?'':'none';if(visible)found++;}
   count.textContent=found+' preset'+(found===1?'':'s');
  };
  search.addEventListener('input',filter);
  for(const preset of presets){
   const row=el('div',{class:'sm-managed-preset'},[el('span',{text:preset.name})]);
   row.append(button('Export','export',async()=>{return this.interaction.exportPreset(preset.name.replace(/[^a-z0-9._-]/gi,'_')+'.stmpreset',await this.repo.export(preset.presetId));}));
   row.append(button('Duplicate','duplicate',async()=>{await this.repo.duplicate(preset.presetId);}));
   if(!preset.presetId.startsWith('bundled-')){
    row.append(button('Rename','rename',async()=>{const name=await this.interaction.prompt('Preset name',preset.name);if(!name?.trim())return false;const current=await this.repo.get(preset.presetId);if(!current)throw Error('Preset no longer exists');await this.repo.update({...current,name:name.trim(),modifiedAt:new Date().toISOString()});}));
    row.append(button('Tags','tags',async()=>{
     const text=await this.interaction.prompt('Preset tags (comma-separated)',preset.tags.join(', '));if(text===null)return false;
     const tags=[...new Set(text.split(',').map(x=>x.trim()).filter(Boolean))];if(tags.length>30||tags.some(tag=>tag.length>64))throw Error('Too many or oversized tags');
     const current=await this.repo.get(preset.presetId);if(!current)throw Error('Preset no longer exists');
     await this.repo.update({...current,tags,modifiedAt:new Date().toISOString()});
    }));
    row.append(button('Delete','delete',async()=>{if(await this.interaction.confirm('Delete this user preset?'))await this.repo.delete(preset.presetId);}));
   }
   for(const id of library.collectionIds){const collection=library.collections[id],member=collection.presetIds.includes(preset.presetId);
    row.append(button((member?'Remove from ':'Add to ')+collection.name,'membership',async()=>{await save(library=>(library.collections[id]?.presetIds.includes(preset.presetId)?removeFromCollection:addToCollection)(library,id,preset.presetId));}));
   }
   rows.push({element:row,text:[preset.name,preset.category,...preset.tags].join(' ').toLowerCase()});
   container.append(row);
  }
  filter();
  for(const warning of this.repo.getWarnings?.()??[])container.append(el('p',{class:'sm-warn',text:warning}));
 }
}
