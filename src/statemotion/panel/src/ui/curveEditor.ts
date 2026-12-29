import { el, svgFromString } from './components.ts';

const clamp=(value:number)=>Math.max(0,Math.min(1,value));
const same=(a:number[],b:number[])=>a.every((x,i)=>x===b[i]);

export class CurveEditor {
  private container: HTMLElement;
  private svg: SVGElement;
  private path: SVGPathElement;
  private responsePath: SVGPathElement;
  private handle1: SVGCircleElement;
  private handle2: SVGCircleElement;
  private line1: SVGLineElement;
  private line2: SVGLineElement;
  private guide: SVGPathElement;
  private zero: SVGLineElement;
  private one: SVGLineElement;
  private caption: HTMLElement;
  private response: ((x:number)=>number)|null = null;
  private editable = true;
  private gesture: {handle:1|2;before:number[];rect:DOMRect;low:number;high:number}|null=null;

  // Curve bounds mapped to the original 0..1 parameter contract.
  private curve = [0.33,0.0,0.67,1.0];
  private low=0;
  private high=1;
  private readonly size=160;
  private readonly padding=20;
  private readonly extent=200;

  constructor(private onChange:(curve:number[])=>void) {
    this.container=el('div',{class:'sm-curve-editor','aria-label':'Transition easing graph'});
    this.caption=el('small',{class:'sm-curve-caption'});
    this.svg=svgFromString(`
      <svg class="sm-curve-svg" width="200" height="200" viewBox="0 0 200 200" role="group" aria-label="Time versus transition value">
        <rect x="20" y="20" width="160" height="160" fill="var(--sm-bg)" stroke="var(--sm-border)" rx="4"/>
        <path class="sm-curve-grid" d="M60 20V180 M100 20V180 M140 20V180 M20 60H180 M20 100H180 M20 140H180" stroke="var(--sm-border)" stroke-width="1" opacity=".6" fill="none"/>
        <line class="sm-curve-zero sm-curve-baseline" x1="20" x2="180" stroke="var(--sm-border-light)" stroke-dasharray="3 4"/>
        <line class="sm-curve-one sm-curve-baseline" x1="20" x2="180" stroke="var(--sm-border-light)" stroke-dasharray="3 4"/>
        <path class="sm-curve-guide" stroke="var(--sm-border-light)" stroke-dasharray="4 4" fill="none"/>
        <path class="sm-curve-response" stroke="var(--sm-accent)" stroke-width="2.5" fill="none" stroke-linecap="round"/>
        <line class="sm-curve-line1" stroke="var(--sm-text-dim)" stroke-width="1.5"/>
        <line class="sm-curve-line2" stroke="var(--sm-text-dim)" stroke-width="1.5"/>
        <path class="sm-curve-path" stroke="var(--sm-accent)" stroke-width="2.5" fill="none" stroke-linecap="round"/>
        <circle class="sm-curve-h1" r="6" fill="var(--sm-bg-2)" stroke="var(--sm-text)" stroke-width="2" style="cursor: pointer;" tabindex="0" role="button" aria-label="First easing handle; use arrow keys"/>
        <circle class="sm-curve-h2" r="6" fill="var(--sm-bg-2)" stroke="var(--sm-text)" stroke-width="2" style="cursor: pointer;" tabindex="0" role="button" aria-label="Second easing handle; use arrow keys"/>
        <text x="20" y="194" fill="var(--sm-text-dim)" font-size="9">Start</text>
        <text x="180" y="194" fill="var(--sm-text-dim)" font-size="9" text-anchor="end">End</text>
      </svg>`);
    this.path=this.svg.querySelector('.sm-curve-path')!;
    this.responsePath=this.svg.querySelector('.sm-curve-response')!;
    this.guide=this.svg.querySelector('.sm-curve-guide')!;
    this.zero=this.svg.querySelector('.sm-curve-zero')!;
    this.one=this.svg.querySelector('.sm-curve-one')!;
    this.line1=this.svg.querySelector('.sm-curve-line1')!;
    this.line2=this.svg.querySelector('.sm-curve-line2')!;
    this.handle1=this.svg.querySelector('.sm-curve-h1')!;
    this.handle2=this.svg.querySelector('.sm-curve-h2')!;
    this.container.append(el('div',{class:'sm-curve-heading',text:'Easing response'}),this.svg,this.caption);
    this.setupInteractions();
    this.updateVisuals();
  }

  public getElement(){return this.container;}

  public setCurve(curve:number[]):void {
    if(curve.length!==4||curve.some(v=>!Number.isFinite(v)))return;
    const next=curve.map(clamp);
    if(this.gesture){
      if(same(next,this.gesture.before))return;
      // A refreshed native snapshot supersedes the old draft.
      this.cancelDrag();
    }
    this.curve=next;
    this.updateVisuals();
  }

  public setResponse(sample:((x:number)=>number)|null,editable=false):void {
    const nextEditable=!sample||editable;
    if(this.gesture){
      if(!nextEditable)this.cancelDrag();
      else return; // Keep geometry stable during an active draft.
    }
    this.response=sample;
    this.editable=nextEditable;
    this.updateVisuals();
  }

  private logicalToPixels(x:number,y:number){return {
    px:this.padding+x*this.size,
    py:this.padding+this.size-(y-this.low)/(this.high-this.low)*this.size
  };}

  private updateVisuals():void {
    const points=this.response?Array.from({length:161},(_,i)=>this.response!(i/160)):null;
    const valid=points?.every(Number.isFinite)?points:null;
    this.low=this.gesture?.low??Math.min(0,...(valid??[]));
    this.high=this.gesture?.high??Math.max(1,...(valid??[]));
    const p1=this.logicalToPixels(0,0),p2=this.logicalToPixels(1,1);
    const h1=this.logicalToPixels(this.curve[0],this.curve[1]),h2=this.logicalToPixels(this.curve[2],this.curve[3]);
    this.path.setAttribute('d',`M ${p1.px} ${p1.py} C ${h1.px} ${h1.py}, ${h2.px} ${h2.py}, ${p2.px} ${p2.py}`);
    this.path.setAttribute('visibility','visible');
    this.guide.setAttribute('d',`M ${p1.px} ${p1.py} L ${p2.px} ${p2.py}`);
    for(const [line,y] of [[this.zero,p1.py],[this.one,p2.py]] as const){
      line.setAttribute('y1',String(y));line.setAttribute('y2',String(y));
    }
    this.responsePath.setAttribute('visibility',valid&&this.editable&&!this.gesture?'visible':'hidden');
    this.responsePath.setAttribute('stroke-dasharray',this.editable?'4 3':'none');
    if(valid)(this.editable?this.responsePath:this.path).setAttribute('d',valid.map((v,i)=>{
      const p=this.logicalToPixels(i/160,v);
      return (i?'L':'M')+p.px+' '+p.py;
    }).join(' '));
    for(const [line,from,to] of [[this.line1,p1,h1],[this.line2,p2,h2]] as const){
      for(const [k,v] of Object.entries({x1:from.px,y1:from.py,x2:to.px,y2:to.py}))line.setAttribute(k,String(v));
      line.setAttribute('visibility',this.editable?'visible':'hidden');
    }
    for(const [index,handle,point] of [[0,this.handle1,h1],[2,this.handle2,h2]] as const){
      handle.setAttribute('cx',String(point.px));handle.setAttribute('cy',String(point.py));
      handle.setAttribute('visibility',this.editable?'visible':'hidden');
      handle.setAttribute('tabindex',this.editable?'0':'-1');
      handle.setAttribute('aria-disabled',String(!this.editable));
      handle.setAttribute('aria-label',`Easing handle ${index/2+1}: time ${this.curve[index].toFixed(2)}, value ${this.curve[index+1].toFixed(2)}; use arrow keys`);
    }
    const range=(this.low<0||this.high>1)?` Range ${this.low.toFixed(2)} to ${this.high.toFixed(2)}.`:'';
    this.caption.textContent=(this.editable?(valid?'Solid: editable curve. Dashed: shaped response.':'Drag handles or use arrow keys; commit on release.'):'Computed response for current easing and shaping.')+range;
  }

  private setupInteractions():void {
    const bind=(handle:SVGCircleElement,index:1|2)=>{
      const start=(e:MouseEvent|TouchEvent)=>{
        if(!this.editable||this.gesture)return;
        if('button' in e&&e.button!==0)return;
        const rect=this.svg.getBoundingClientRect();
        if(rect.width<=0||rect.height<=0)return;
        e.preventDefault();
        this.gesture={handle:index,before:[...this.curve],rect,low:this.low,high:this.high};
        document.addEventListener('mousemove',this.onDrag);
        document.addEventListener('mouseup',this.finishDrag);
        document.addEventListener('touchmove',this.onDrag,{passive:false});
        document.addEventListener('touchend',this.finishDrag);
        document.addEventListener('touchcancel',this.cancelDrag);
        document.addEventListener('keydown',this.onKey);
        document.addEventListener('visibilitychange',this.cancelDrag);
        globalThis.window?.addEventListener('blur',this.cancelDrag);
        globalThis.window?.addEventListener('resize',this.cancelDrag);
      };
      handle.addEventListener('mousedown',start);
      handle.addEventListener('touchstart',start,{passive:false});
      handle.addEventListener('keydown',e=>{
        if(!this.editable||this.gesture||this.container.isConnected===false)return;
        const key=(e as KeyboardEvent).key;
        const offset: number[]|undefined = ({ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowDown:[0,-1],ArrowUp:[0,1]} as Record<string,number[]>)[key];
        if(!offset)return;
        e.preventDefault();e.stopPropagation();
        const before=[...this.curve],i=(index-1)*2,step=(e as KeyboardEvent).shiftKey ? .1 : .01;
        this.curve[i]=clamp(this.curve[i]+offset[0]*step);
        this.curve[i+1]=clamp(this.curve[i+1]+offset[1]*step);
        this.updateVisuals();
        if(!same(before,this.curve))this.onChange([...this.curve]);
      });
    };
    bind(this.handle1,1);bind(this.handle2,2);
  }

  private geometryCurrent():boolean {
    const before=this.gesture?.rect,now=this.svg.getBoundingClientRect();
    return !!before&&this.container.isConnected!==false&&now.width>0&&now.height>0&&
      [now.width-before.width,now.height-before.height,now.left-before.left,now.top-before.top].every(v=>Math.abs(v)<.5);
  }

  private onDrag=(e:MouseEvent|TouchEvent)=>{
    if(!this.gesture)return;
    if(!this.geometryCurrent()){this.cancelDrag();return;}
    const point='clientX' in e?e:e.touches?.[0];
    if(!point)return;
    e.preventDefault();
    const {rect,handle,low,high}=this.gesture;
    const scale=Math.min(rect.width,rect.height)/this.extent;
    const left=rect.left+(rect.width-scale*this.extent)/2;
    const top=rect.top+(rect.height-scale*this.extent)/2;
    const x=clamp(((point.clientX-left)/scale-this.padding)/this.size);
    const y=clamp(low+(1-((point.clientY-top)/scale-this.padding)/this.size)*(high-low));
    if(!Number.isFinite(x)||!Number.isFinite(y))return;
    this.curve[(handle-1)*2]=x;
    this.curve[(handle-1)*2+1]=y;
    this.updateVisuals();
  };

  private detachDrag(){
    document.removeEventListener('mousemove',this.onDrag);
    document.removeEventListener('mouseup',this.finishDrag);
    document.removeEventListener('touchmove',this.onDrag);
    document.removeEventListener('touchend',this.finishDrag);
    document.removeEventListener('touchcancel',this.cancelDrag);
    document.removeEventListener('keydown',this.onKey);
    document.removeEventListener('visibilitychange',this.cancelDrag);
    globalThis.window?.removeEventListener('blur',this.cancelDrag);
    globalThis.window?.removeEventListener('resize',this.cancelDrag);
  }

  private onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();this.cancelDrag();}};
  private cancelDrag=()=>{
    if(!this.gesture)return;
    this.curve=this.gesture.before;this.gesture=null;
    this.detachDrag();this.updateVisuals();
  };
  private finishDrag=()=>{
    if(!this.gesture)return;
    if(!this.geometryCurrent()){this.cancelDrag();return;}
    const before=this.gesture.before;this.gesture=null;
    this.detachDrag();this.updateVisuals();
    if(!same(before,this.curve))this.onChange([...this.curve]);
  };
}
