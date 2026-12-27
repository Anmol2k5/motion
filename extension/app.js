import presets from './catalog.json';
import {apply,plan} from './engine.js';
const $=id=>document.getElementById(id);
function el(parent,cls,text='',tag='div'){
 const x=document.createElement(tag);x.className=cls;
 if(text)x.textContent=text;
 parent.appendChild(x);return x;
}
function clear(x){while(x.firstChild)x.removeChild(x.firstChild)}
function click(x,fn,label){
 x.setAttribute('role','button');x.setAttribute('tabindex','0');
 if(label)x.setAttribute('aria-label',label);
 x.addEventListener('click',e=>{e.stopPropagation();fn()});
 x.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.stopPropagation();e.preventDefault();fn()}});
 return x;
}
function action(parent,text,fn,cls='',label){
 return click(el(parent,'action '+cls,text),fn,label||text);
}
function read(key){
 try{return JSON.parse(localStorage.getItem('keys.'+key)||'[]')}catch{return []}
}
function save(key,value){
 try{localStorage.setItem('keys.'+key,JSON.stringify(value))}catch{status('Storage unavailable. Changes are session only.')}
}
const status=msg=>$('status').textContent=msg;
const favorites=new Set(read('favorites'));
let saved=read('saved'),picked=presets.find(p=>p.name==='Gentle Push'),mode='Presets',category='All Presets',term='',size=1;
let descending=false,busy=false,duration,easing,collapsed=new Set(),drawer=false,width=0,sidebar=0;
let animated=null,timer=null,progress=0;
const categories=['Fades','Graphics',...[...new Set(presets.map(p=>p.category))].filter(c=>!['Fades','Graphics'].includes(c)).sort()];
const eases=['Linear','Ease in','Ease out','Smooth','Custom','Spring','Bounce'];
function current(){
 const parameters={...picked.parameters};
 if(easing!==undefined)parameters['transition.easing']=easing;
 return {...picked,parameters};
}
function stop(){
 clearInterval(timer);timer=null;
 if(animated?.reset) animated.reset();
 animated=null;
}
function artwork(parent,p,w,h,large){
 const box=el(parent,'art');box.style.width=w+'px';box.style.height=h+'px';
 el(box,'tile','','img').src='board.png';
 const logo=el(box,'symbol','','img');logo.src='mark.png';
 const q=p.parameters,frames=plan(q,1/60,0,3,large?duration:undefined);
 function paint(f){
  const t=f===null?1:frames[Math.round(f*(frames.length-1))].t;
  function val(id,def,axis){
   const v=side=>{const raw=q['transform.'+id+'.'+side];return (axis?raw?.[axis]:raw)??def};
   return v('a')+(v('b')-v('a'))*t;
  }
  const s=h*(large ? .46 : .7)*(f===null?1:Math.max(0,val('scaleX',1)));
  const x=f===null ? .5 : val('position',.5,'x'),y=f===null ? .5 : val('position',.5,'y');
  logo.style.width=s+'px';logo.style.height=s+'px';
  logo.style.left=(x*w-s/2-1)+'px';logo.style.top=(y*h-s/2-1)+'px';
  logo.style.opacity=String(f===null?1:Math.min(1,Math.max(0,val('opacity',1))));
  logo.style.transform='rotate('+(f===null?0:val('rotation',0)*180/Math.PI)+'deg)';
 }
 paint(large?progress:null);
 return {box,paint,reset:large?null:()=>paint(null)};
}
function play(view,seconds,update){
 stop();animated=view;
 const start=Date.now();
 timer=setInterval(()=>{
  const f=Math.min(1,(Date.now()-start)/(1000*seconds));
  view.paint(f);if(update)update(f);
  if(f===1){clearInterval(timer);timer=null}
 },33);
}
function choose(p){
 progress=0;
 picked=p;easing=p.ease;duration=p.seconds;
 status('Open Manage to preview or adjust timing.');
}
function summary(){
 const bar=$('summary');clear(bar);
 el(bar,'fill',picked.name).id='chosen';
 if(width>=445)el(bar,'tiny timing',(duration?duration+' s':'Preset timing')+'   ·   '+(eases[easing??picked.parameters['transition.easing']??3])+'   ');
 action(bar,busy?'Writing…':'Apply preset',run,'active').id='apply';
}
async function run(){
 if(busy)return;
 const preset=current();busy=true;summary();status('Checking Premiere selection…');
 try{
  const n=await apply(require('premierepro'),preset,duration);
  status(preset.name+' · '+n+' key times verified. Undo twice to restore.');
 }catch(e){status(e.message||String(e))}
 finally{busy=false;summary()}
}
function list(name){
 if(name==='Favorites')return presets.filter(p=>favorites.has(p.name));
 if(name==='User Presets')return saved;
 return name==='All Presets'?presets:presets.filter(p=>p.category===name);
}
function toggle(){drawer=!drawer;render()}
function navigation(){
 const panel=$('side');clear(panel);
 const searchBar=el(panel,'bar row');
 const search=el(searchBar,'','','input');search.id='search';search.type='text';
 search.placeholder='Search presets…';search.value=term;
 search.addEventListener('input',()=>{term=search.value;cards()});
 search.addEventListener('keydown',e=>{if(e.key==='Enter'&&width<480)toggle()});
 function group(title,items){
  el(panel,'label','⌄   '+title);
  for(const name of items){
   const nav=click(el(panel,'nav'+(name===category?' current':'')),()=>{
    category=name;term='';if(width<480)drawer=false;render();
   },name);
   el(nav,'fill',name);el(nav,'tiny',String(list(name).length));
  }
 }
 group('LIBRARY',['All Presets','Favorites','User Presets']);
 group('COLLECTIONS',categories);
}
function cards(keep=false){
 stop();
 const grid=$('cards'),prev=grid.scrollTop;
 clear(grid);clear($('tools'));
 const tools=$('tools');
 action(tools,'☰',toggle,'small','Toggle library');
 const matches=list(category).filter(p=>(p.name+' '+p.category).toLowerCase().includes(term.toLowerCase().trim()));
 el(tools,'',category).id='title';
 el(tools,'fill tiny',String(matches.length));
 action(tools,descending?'Z–A':'A–Z',()=>{descending=!descending;cards()});
 const available=width-sidebar-36;
 const cols=Math.max(1,Math.floor(available/[94,width<360?109:126,165][size]));
 const w=Math.max(60,Math.floor(available/cols)-8),h=Math.round(w*9/16);
 const groups=category==='All Presets'||category==='Favorites'?categories:[category];
 for(const name of groups){
  const items=matches.filter(p=>groups.length===1||p.category===name).sort((a,b)=>(descending?-1:1)*a.name.localeCompare(b.name));
  if(!items.length)continue;
  const closed=collapsed.has(name);
  const g=click(el(grid,'row group'),()=>{if(closed)collapsed.delete(name);else collapsed.add(name);cards(true)},name+' section');
  el(g,'tiny',(closed?'›   ':'⌄   ')+name.toUpperCase());el(g,'fill line');el(g,'tiny',String(items.length));
  if(closed)continue;
  let row;
  items.forEach((p,i)=>{
   if(i%cols===0)row=el(grid,'row');
   const card=el(row,'card'+(picked===p?' chosen':''));card.style.width=w+'px';
   const v=artwork(card,p,w,h,false);
   const fav=favorites.has(p.name);
   click(el(v.box,'star'+(fav?' starred':''),p.user?'×':fav?'★':'☆'),()=>{
    if(p.user){saved=saved.filter(x=>x!==p);save('saved',saved);if(picked===p)choose(presets[0]);summary()}
    else{if(fav)favorites.delete(p.name);else favorites.add(p.name);save('favorites',[...favorites])}
    navigation();cards(true);
   },p.user?'Remove saved preset':'Toggle favorite');
   el(card,'caption',p.name);
   card.addEventListener('mouseenter',()=>play(v,1.15));
   card.addEventListener('mouseleave',()=>{if(animated===v)stop()});
   click(card,()=>{
    for(const item of document.querySelectorAll('.chosen'))item.className='card';
    card.className='card chosen';choose(p);summary();play(v,1.15);
   },p.name);
  });
 }
 if(!matches.length)el(grid,'label',term?'No matching presets':category==='Favorites'?'Use ☆ to add favorites.':'Save a preset from Manage.');
 grid.scrollTop=keep?prev:0;
}
function manage(){
 const editor=$('editor');clear(editor);
 const p=current(),w=Math.max(180,Math.min(620,width-50)),h=Math.round(w*9/16);
 el(editor,'',p.name);el(editor,'tiny',p.description);
 const view=artwork(editor,p,w,h,true);
 const transport=el(editor,'row');
 const percent=el(transport,'tiny fill','Sample · '+Math.round(progress*100)+'%');
 const update=f=>{progress=f;percent.textContent='Sample · '+Math.round(f*100)+'%'};
 const jump=f=>{stop();update(f);view.paint(f)};
 action(transport,'A',()=>jump(0));
 action(transport,'Play',()=>play(view,duration??(p.parameters['transition.durationSeconds']||1),update),'active');
 action(transport,'B',()=>jump(1));
 function choices(label,values,selected,change){
  el(editor,'label',label);
  const line=el(editor,'wrap');
  for(const [name,val] of values)action(line,name,()=>{stop();change(val);manage();summary()},val===selected?'active':'');
 }
 choices('DURATION',[['Preset',undefined],['0.5 s',.5],['1 s',1],['2 s',2],['3 s',3]],duration,v=>duration=v);
 choices('EASING',[['Preset',undefined],...eases.map((s,i)=>[s,i]).filter(a=>a[1]!==4)],easing,v=>easing=v);
 el(editor,'label','LIBRARY');
 const bar=el(editor,'wrap');
 action(bar,'Save as user preset',()=>{
  if(saved.length>=100){status('Remove a saved preset before adding another.');return}
  const name=(picked.sourceName||picked.name)+' #'+Date.now().toString().slice(-5);
  saved.unshift({...p,name,sourceName:picked.sourceName||picked.name,user:true,seconds:duration,ease:easing});

  save('saved',saved);status('Saved '+name+' in User Presets.');
 });
 action(bar,'Reset',()=>{stop();choose(picked);progress=0;manage();summary()});
 el(editor,'tiny','Applies editable keyframes to one selected clip. Existing animation on affected properties is protected.');
}
function render(){
 stop();
 width=Math.round(document.body.clientWidth||document.body.getBoundingClientRect().width||window.innerWidth||640);
 const library=mode==='Presets',wide=width>=480;
 const top=$('top');clear(top);
 for(const label of ['Presets','Manage'])action(top,label,()=>{mode=label;progress=0;render()},'tab'+(mode===label?' active':''));
 el(top,'fill');
 if(library&&width>=320){
  action(top,'−',()=>{size=Math.max(0,size-1);cards()},'small','Smaller thumbnails');
  action(top,'+',()=>{size=Math.min(2,size+1);cards()},'small','Larger thumbnails');
 }
 $('layout').style.display=library?'flex':'none';
 $('editor').style.display=library?'none':'block';
 sidebar=wide?(drawer?0:Math.min(204,Math.floor(width*.31))):(drawer?width:0);
 $('side').style.display=sidebar?'block':'none';$('side').style.width=sidebar+'px';
 $('browse').style.display=!wide&&drawer?'none':'flex';
 if(library){
  if(!wide&&drawer){
   clear(top);action(top,'← Back to presets',toggle,'active');
  }
  navigation();if(wide||!drawer)cards();
 }else manage();
 summary();
}
render();
let resize;
window.addEventListener('resize',()=>{clearTimeout(resize);resize=setTimeout(render,120)});
