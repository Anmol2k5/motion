import presets from './catalog.json';
import {apply} from './engine.js';
const $=id=>document.getElementById(id);
let selection=presets.find(p=>p.name==='Gentle Push'),duration,busy=false;
function show(){
 const term=$('search').value.toLowerCase().trim();
 const matches=presets.filter(p=>(p.name+' '+p.category).toLowerCase().includes(term));
 if(!matches.includes(selection))selection=matches[0];
 const list=$('library'),scroll=list.scrollTop;
 while(list.firstChild)list.removeChild(list.firstChild);
 $('count').textContent=matches.length+' presets';
 $('apply').disabled=!selection||busy;
 $('name').textContent=selection?.name||'No matches';
 $('description').textContent=selection?.description||'Clear your search to see all presets.';
 for(const p of matches){
  const row=document.createElement('button');
  row.textContent=p.name+'  ·  '+p.category;
  if(p===selection)row.className='active';
  row.addEventListener('click',()=>{if(!busy){selection=p;show()}});
  list.appendChild(row);
 }
 list.scrollTop=scroll;
}
const times={auto:undefined,short:.5,one:1,two:2};
for(const id of Object.keys(times))$(id).addEventListener('click',()=>{
 duration=times[id];
 for(const key of Object.keys(times))$(key).className=id===key?'active':'';
});
$('search').addEventListener('input',show);
$('apply').addEventListener('click',async()=>{
 if(!selection||busy)return;
 const preset=selection;
 busy=true;$('apply').disabled=true;
 $('status').textContent='Checking clip…';
 try{
  const n=await apply(require('premierepro'),preset,duration);
  $('status').textContent=preset.name+' · '+n+' key times verified. Undo twice to restore.';
 }catch(e){$('status').textContent=e.message||String(e)}
 finally{busy=false;$('apply').disabled=!selection}
});
presets.sort((a,b)=>a===selection?-1:b===selection?1:a.category.localeCompare(b.category)||a.name.localeCompare(b.name));
show();
