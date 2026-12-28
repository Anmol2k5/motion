import {el,clear,svgFromString} from './components.ts';
import {compileCurve,parseCurve,validateCurve,linearCurve,presetCurve,insertKnot,removeKnot,moveKnot,moveHandle,setLinked,reverseCurve,changeCurveMode,type CurveDocument,type CurvePoint,type GraphPreset} from '../domain/advancedCurve.ts';
export interface AdvancedCurveOptions {
  initial?:CurveDocument;
  onChange?:(curve:CurveDocument)=>void;
  onBake?:(curve:CurveDocument)=>Promise<void>;
}
const KEY='statemotion.curves.v1';
const W=320,H=206,P=20;
const clamp=(n:number,a:number,b:number)=>Math.min(b,Math.max(a,n));
export function mountAdvancedCurveEditor(container:HTMLElement,options:AdvancedCurveOptions={}) {
  let current=validateCurve(options.initial??linearCurve()),ghost:CurveDocument|null=null;
  let undo:CurveDocument[]=[],redo:CurveDocument[]=[],selected=0,side:'point'|'incoming'|'outgoing'='point';
  let from=0,to=1,low=-.4,high=1.4,grid=10,snap=false,playhead=0,timer:ReturnType<typeof setInterval>|undefined,disposed=false;
  const root=el('section',{class:'sm-advanced-curves','aria-label':'Advanced curve editor'});
  const note=el('p',{class:'sm-small',text:'Editable value or speed graph for native keyframes. Multi-point curves are not stored in the current A/B effect contract.'});
  const toolbar=el('div',{class:'sm-actionbar'}),graph=el('div',{class:'sm-curve-graph'}),props=el('div',{class:'sm-actionbar'});
  const status=el('p',{class:'sm-small',role:'status','aria-live':'polite'});
  const exchange=el('textarea',{class:'sm-input',rows:'4','aria-label':'Curve document JSON',placeholder:'Copy curve JSON here to import'});
  const savedName=el('input',{class:'sm-input','aria-label':'Curve name',placeholder:'My curve'});
  const savedSelect=el('select',{class:'sm-input','aria-label':'Saved curves'});
  const savedActions=el('div',{class:'sm-actionbar'});
  const transport=el('div',{class:'sm-curve-transport'});
  const scrub=el('input',{type:'range',min:'0',max:'1000',step:'1',value:'0','aria-label':'Scrub curve sample time'});
  const readout=el('small',{class:'sm-curve-readout','aria-label':'Calculated curve sample'});
  root.append(note,toolbar,graph,transport,props,status,exchange,savedName,savedSelect,savedActions);
  container.append(root);
  const msg=(text:string)=>status.textContent=text;
  function guarded(run:()=>void){try{if(!disposed)run()}catch(e){msg(e instanceof Error?e.message:'Invalid curve change')}}
  const button=(label:string,run:()=>void,id:string)=>{const b=el('button',{type:'button',class:'sm-btn secondary',text:label,'data-action':id});b.addEventListener('click',()=>guarded(()=>{if(drag)cancelDrag();run()}));return b};
  function checkSelection(){selected=clamp(selected,0,current.knots.length-1);if(selected===0&&side==='incoming'||selected===current.knots.length-1&&side==='outgoing')side='point'}
  function notify(){options.onChange?.(validateCurve(current))}
  function commit(next:CurveDocument,previous=current){
    stopPlayback();
    next=validateCurve(next);if(JSON.stringify(next)===JSON.stringify(previous)){current=next;return}
    undo.push(validateCurve(previous));if(undo.length>100)undo.shift();redo=[];current=next;checkSelection();render();notify();msg('Curve updated.');
  }
  function restore(c:CurveDocument){stopPlayback();current=validateCurve(c);checkSelection();render();notify()}
  const mode=el('select',{class:'sm-input','aria-label':'Graph mode'});
  for(const [value,label] of [['value','Value graph'],['speed','Speed graph']])mode.append(el('option',{value,text:label}));
  mode.value=current.mode;
  mode.addEventListener('change',()=>guarded(()=>{const next=mode.value==='speed'?'speed':'value';if(drag)cancelDrag();commit(changeCurveMode(next));}));
  const preset=el('select',{class:'sm-input','aria-label':'Curve template'});
  for(const name of ['linear','ease','spring','elastic','bounce'])preset.append(el('option',{value:name,text:name[0].toUpperCase()+name.slice(1)}));
  const gridInput=el('input',{class:'sm-input',type:'number',min:'2',max:'32',value:'10','aria-label':'Grid divisions'});
  gridInput.style.width='65px';
  gridInput.addEventListener('change',()=>guarded(()=>{if(drag)cancelDrag();grid=clamp(Math.round(Number(gridInput.value)||10),2,32);gridInput.value=String(grid);renderGraph()}));
  const snapInput=el('input',{type:'checkbox','aria-label':'Snap curve points to grid'});
  snapInput.addEventListener('change',()=>{snap=snapInput.checked});
  function shift(delta:number){const span=to-from;from=clamp(from+delta,0,1-span);to=from+span;renderGraph()}
  function zoom(factor:number){const center=(from+to)/2,span=clamp((to-from)*factor,.05,1);from=clamp(center-span/2,0,1-span);to=from+span;renderGraph()}
  function fit(){from=0;to=1;const ys=current.knots.flatMap(k=>[k.y,k.incoming.y,k.outgoing.y]);low=Math.min(0,...ys)-.12;high=Math.max(1,...ys)+.12;renderGraph()}
  toolbar.append(mode,preset,button('Template',()=>{commit(presetCurve(preset.value as GraphPreset));fit()},'curve-template'),
    button('Add point',()=>{const i=Math.min(selected,current.knots.length-2);const x=(current.knots[i].x+current.knots[i+1].x)/2;commit(insertKnot(current,x));selected=i+1;side='point';render()},'curve-add'),
    button('Delete point',()=>commit(removeKnot(current,selected)),'curve-remove'),
    button('Undo',()=>{const c=undo.pop();if(c){redo.push(current);restore(c)}},'curve-undo'),
    button('Redo',()=>{const c=redo.pop();if(c){undo.push(current);restore(c)}},'curve-redo'),
    button('Reverse',()=>commit(reverseCurve(current)),'curve-reverse'),
    button('Reset',()=>{commit(linearCurve(current.mode));fit()},'curve-reset'),
    button('Ghost',()=>{ghost=ghost?null:validateCurve(current);renderGraph()},'curve-ghost'),
    button('Zoom +',()=>zoom(.65),'curve-zoom-in'),button('Zoom −',()=>zoom(1.55),'curve-zoom-out'),
    button('←',()=>shift(-(to-from)/4),'curve-pan-left'),button('→',()=>shift((to-from)/4),'curve-pan-right'),
    button('Fit',fit,'curve-fit'),el('label',{},[snapInput,'Snap']),gridInput,
    button('Play',()=>togglePlayback(),'curve-play'));
  const playButton=toolbar.querySelector<HTMLButtonElement>('[data-action="curve-play"]')!;
  transport.append(scrub,readout);
  scrub.addEventListener('input',()=>{stopPlayback();playhead=clamp(Number(scrub.value)/1000,0,1);syncTransport()});
  function syncTransport(){
    scrub.value=String(Math.round(playhead*1000));
    const sample=compileCurve(current),ordinate=sample.ordinate(playhead),progress=sample.progress(playhead);
    const description=(playhead*100).toFixed(1)+'% time \u00b7 '+(current.mode==='speed'?'speed '+ordinate.toFixed(2)+' \u00b7 ':'')+'value '+progress.toFixed(3);
    readout.textContent=description;scrub.setAttribute('aria-valuetext',description);
    const line=graph.querySelector('.sm-curve-playhead');
    if(line){const px=x(playhead);line.setAttribute('x1',String(px));line.setAttribute('x2',String(px));line.setAttribute('visibility',playhead<from||playhead>to?'hidden':'visible')}
  }
  function stopPlayback(){
    if(timer!==undefined){clearInterval(timer);timer=undefined}
    playButton.textContent='Play';playButton.setAttribute('aria-pressed','false');
    document.removeEventListener('visibilitychange',stopPlayback);
  }
  function togglePlayback(){
    if(timer!==undefined){stopPlayback();return;}
    if(playhead>=1)playhead=0;
    const start=Date.now()-playhead*1500;
    playButton.textContent='Pause';playButton.setAttribute('aria-pressed','true');
    document.addEventListener('visibilitychange',stopPlayback);
    timer=setInterval(()=>{
      if(disposed||root.isConnected===false||document.hidden){stopPlayback();return;}
      playhead=((Date.now()-start)%1500)/1500;syncTransport();
    },60);
  }
  playButton.setAttribute('aria-pressed','false');
  const x=(n:number)=>P+(n-from)/(to-from)*(W-2*P);
  const y=(n:number)=>H-P-(n-low)/(high-low)*(H-2*P);
  const coords=(p:CurvePoint)=>({x:x(p.x),y:y(p.y)});
  let drag:{before:CurveDocument;index:number;side:'point'|'incoming'|'outgoing';rect:DOMRect}|null=null;
  const pointPath=(doc:CurveDocument,progress:boolean)=> {
    const f=compileCurve(doc);return Array.from({length:129},(_,i)=>{const t=from+(to-from)*i/128,ordinate=progress?f.progress(t):f.ordinate(t);return (i?'L':'M')+x(t).toFixed(3)+' '+y(ordinate).toFixed(3)}).join(' ');
  };
  function renderGraph(){
    if(disposed)return;
    clear(graph);
    const segments=current.knots.slice(1).map((r,i)=>{const l=current.knots[i],out=coords(l.outgoing),inn=coords(r.incoming),p=coords(r);return `C ${out.x} ${out.y},${inn.x} ${inn.y},${p.x} ${p.y}`});
    const guides=Array.from({length:grid+1},(_,i)=>`<line x1="${P+i*(W-2*P)/grid}" x2="${P+i*(W-2*P)/grid}" y1="${P}" y2="${H-P}" stroke="#363640"/><line x1="${P}" x2="${W-P}" y1="${P+i*(H-2*P)/grid}" y2="${P+i*(H-2*P)/grid}" stroke="#363640"/>`).join('');
    const handles=current.knots.map((k,i)=>{
      const p=coords(k);
      const curveHandle=(s:'incoming'|'outgoing')=>{
        const h=coords(k[s]);return `<line x1="${p.x}" y1="${p.y}" x2="${h.x}" y2="${h.y}" stroke="#a09ab0"/><circle class="curve-h-${i}-${s}" cx="${h.x}" cy="${h.y}" r="4" fill="#dcb9ff" stroke="#26222d"/>`
      };
      return (i?curveHandle('incoming'):'')+(i<current.knots.length-1?curveHandle('outgoing'):'')+`<circle class="curve-h-${i}-point" cx="${p.x}" cy="${p.y}" r="5" fill="${selected===i?'#f3e5ff':'#8352bc'}" stroke="#25222b"/>`;
    }).join('');
    const origin=coords(current.knots[0]),curve=`M ${origin.x} ${origin.y} `+segments.join(' ');
    const svg=svgFromString(`<svg width="100%" height="206" viewBox="0 0 ${W} ${H}" style="overflow:hidden"><rect x="${P}" y="${P}" width="${W-2*P}" height="${H-2*P}" fill="#201e25" stroke="#565064"/>${guides}
      ${ghost?`<path d="${pointPath(ghost,false)}" stroke="#79747f" fill="none" stroke-width="1.5"/>`:''}
      <path d="${curve}" stroke="#b179ee" fill="none" stroke-width="2.5"/>
      ${current.mode==='speed'?`<path d="${pointPath(current,true)}" stroke="#63c6ce" fill="none" stroke-width="1.5"/>`:''}
      ${handles}<line class="sm-curve-playhead" x1="${x(playhead)}" x2="${x(playhead)}" y1="${P}" y2="${H-P}" stroke="#c0dbfb"/></svg>`);
    graph.append(svg);syncTransport();
    for(let i=0;i<current.knots.length;i++)for(const s of ['incoming','outgoing','point'] as const){
      const target=svg.querySelector('.curve-h-'+i+'-'+s);
      target?.addEventListener('mousedown',event=>{
        if(disposed||drag)return;stopPlayback();const e=event as MouseEvent;e.preventDefault();selected=i;side=s;
        const rect=svg.getBoundingClientRect();if(rect.width<=0||rect.height<=0)return;
        drag={before:validateCurve(current),index:i,side:s,rect};
        document.addEventListener('mousemove',onMove);document.addEventListener('mouseup',onUp);
        document.addEventListener('keydown',onDragKey);
        document.addEventListener('visibilitychange',cancelDrag);
        globalThis.window?.addEventListener('blur',cancelDrag);
        globalThis.window?.addEventListener('resize',cancelDrag);
        renderFields();
      });
    }
  }
  function onMove(e:MouseEvent){
    if(!drag||disposed)return;e.preventDefault();
    if(!geometryIsCurrent()){cancelDrag();return;}
    // SVG viewBox default meet letterboxes when host narrows the panel.
    const scale=Math.min(drag.rect.width/W,drag.rect.height/H),left=drag.rect.left+(drag.rect.width-W*scale)/2,top=drag.rect.top+(drag.rect.height-H*scale)/2;
    let px=from+((e.clientX-left)/scale-P)/(W-2*P)*(to-from);
    let py=low+(H-P-(e.clientY-top)/scale)/(H-2*P)*(high-low);
    if(snap){px=Math.round(px*grid)/grid;py=Math.round(py*grid)/grid;}
    guarded(()=>{current=drag!.side==='point'?moveKnot(drag!.before,drag!.index,{x:px,y:py}):moveHandle(drag!.before,drag!.index,drag!.side,{x:px,y:py});renderGraph();renderFields()});
  }
  function geometryIsCurrent(){
    const live=graph.querySelector('svg')?.getBoundingClientRect(),saved=drag?.rect;
    return !!live&&!!saved&&live.width>0&&live.height>0&&[live.left-saved.left,live.top-saved.top,live.width-saved.width,live.height-saved.height].every(n=>Math.abs(n)<.5);
  }
  function detachDrag(){
    document.removeEventListener('mousemove',onMove);document.removeEventListener('mouseup',onUp);
    document.removeEventListener('keydown',onDragKey);document.removeEventListener('visibilitychange',cancelDrag);
    globalThis.window?.removeEventListener('blur',cancelDrag);
    globalThis.window?.removeEventListener('resize',cancelDrag);
  }
  function cancelDrag(){
    if(!drag)return;current=drag.before;drag=null;detachDrag();
    if(!disposed){render();msg('Curve drag canceled.')}
  }
  function onDragKey(e:KeyboardEvent){if(e.key==='Escape'){e.preventDefault();cancelDrag()}}
  function onUp(){
    if(!drag)return;if(!geometryIsCurrent()){cancelDrag();return}
    const before=drag.before;drag=null;detachDrag();
    guarded(()=>commit(current,before));render();
  }
  function renderFields(){
    clear(props);checkSelection();
    const k=current.knots[selected],p=side==='point'?k:k[side];
    const pointPicker=el('select',{class:'sm-input','aria-label':'Selected knot'});
    current.knots.forEach((_,i)=>pointPicker.append(el('option',{value:String(i),text:'Point '+(i+1)})));
    pointPicker.value=String(selected);pointPicker.addEventListener('change',()=>{selected=Number(pointPicker.value);side='point';render()});
    const part=el('select',{class:'sm-input','aria-label':'Selected curve handle'});
    for(const [v,label] of [['point','Point'],['incoming','In handle'],['outgoing','Out handle']])if(v==='point'||v==='incoming'&&selected>0||v==='outgoing'&&selected<current.knots.length-1)part.append(el('option',{value:v,text:label}));
    part.value=side;part.addEventListener('change',()=>{side=part.value as typeof side;renderFields()});
    const xn=el('input',{class:'sm-input',type:'number',step:'.01',value:String(+p.x.toFixed(5)),'aria-label':'Time coordinate'});
    const yn=el('input',{class:'sm-input',type:'number',step:'.01',value:String(+p.y.toFixed(5)),'aria-label':'Value or speed coordinate'});
    xn.style.width='80px';yn.style.width='80px';
    const update=()=>guarded(()=>{const value={x:Number(xn.value),y:Number(yn.value)};if(drag)cancelDrag();commit(side==='point'?moveKnot(current,selected,value):moveHandle(current,selected,side,value))});
    xn.addEventListener('change',update);yn.addEventListener('change',update);
    const linked=el('input',{type:'checkbox','aria-label':'Linked handles'});linked.checked=k.linked;
    linked.disabled=selected===0||selected===current.knots.length-1;
    linked.addEventListener('change',()=>guarded(()=>{const checked=linked.checked;if(drag)cancelDrag();commit(setLinked(current,selected,checked))}));
    props.append(pointPicker,part,el('label',{},['X ',xn]),el('label',{},['Y ',yn]),el('label',{},[linked,'Linked']));
  }
  function readSaved():Record<string,CurveDocument>{
    const raw=JSON.parse(globalThis.localStorage?.getItem(KEY)??'{}');if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Invalid local curves');
    const result:Record<string,CurveDocument>=Object.create(null);
    for(const [name,doc] of Object.entries(raw).slice(0,100)){try{result[name]=validateCurve(doc)}catch{/* refuse malformed saved data */}}
    return result;
  }
  function refreshSaved(){clear(savedSelect);savedSelect.append(el('option',{value:'',text:'Saved curves'}));try{for(const name of Object.keys(readSaved()).sort())savedSelect.append(el('option',{value:name,text:name}))}catch{/* storage may be unavailable in injected DOM */}}
  savedActions.append(button('Copy JSON',()=>{exchange.value=JSON.stringify(current,null,2);exchange.focus();exchange.select?.();msg('Curve document prepared; use Ctrl+C to copy.')},'curve-copy'),
    button('Import JSON',()=>{commit(parseCurve(exchange.value));fit()},'curve-import'),
    button('Save curve',()=>{const name=savedName.value.trim();if(!name||name.length>80)throw Error('Enter a curve name up to 80 characters');const curves=readSaved();if(Object.prototype.hasOwnProperty.call(curves,name))throw Error('Choose a new name; existing curve is preserved');if(Object.keys(curves).length>=100)throw Error('Saved curve limit reached');curves[name]=validateCurve(current);if(!globalThis.localStorage)throw Error('Curve storage unavailable');globalThis.localStorage.setItem(KEY,JSON.stringify(curves));refreshSaved();msg('Saved '+name)},'curve-save'),
    button('Load curve',()=>{const doc=readSaved()[savedSelect.value];if(!doc)throw Error('Select a saved curve');commit(doc);fit()},'curve-load'));
  if(options.onBake){
    const bake=button('Review native bake',()=>{bake.disabled=true;void options.onBake!(validateCurve(current)).catch(e=>msg(String(e))).finally(()=>bake.disabled=false)},'curve-bake');savedActions.append(bake);
  }
  function render(){mode.value=current.mode;renderGraph();renderFields()}
  refreshSaved();render();
  return {getCurve:()=>validateCurve(current),setCurve:(doc:CurveDocument)=>{if(disposed)return;if(drag)cancelDrag();commit(doc);fit()},dispose(){disposed=true;stopPlayback();cancelDrag();detachDrag();root.remove()}};
}
