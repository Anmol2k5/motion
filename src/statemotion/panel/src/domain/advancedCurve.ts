// Original piecewise cubic graph model. Time is monotonic, all coordinates
// are finite, and speed curves integrate velocity with respect to time.
export interface CurvePoint { x: number; y: number }
export interface CurveKnot extends CurvePoint {
  incoming: CurvePoint; outgoing: CurvePoint; linked: boolean;
}
export interface CurveDocument {
  version: 1; mode: 'value' | 'speed'; knots: CurveKnot[];
}
export const MAX_KNOTS = 65;
const EPS = 1e-6;
const LIMIT = 32;
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const clip = (n:number,a:number,b:number) => Math.max(a,Math.min(b,n));
const copy = (p:CurvePoint):CurvePoint=>({x:p.x,y:p.y});
const lerp = (a:CurvePoint,b:CurvePoint,t:number):CurvePoint=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
function object(v:unknown):v is Record<string,unknown>{return typeof v==='object'&&v!==null&&!Array.isArray(v)}
function readPoint(v:unknown,mode:CurveDocument['mode']):CurvePoint{
  if(!object(v)||!finite(v.x)||!finite(v.y)||v.x<0||v.x>1||Math.abs(v.y)>LIMIT||(mode==='speed'&&v.y<0))throw Error('Invalid graph coordinate');
  return {x:v.x,y:v.y};
}
export function validateCurve(raw:unknown):CurveDocument {
  if(!object(raw)||raw.version!==1||(raw.mode!=='value'&&raw.mode!=='speed')||!Array.isArray(raw.knots)||raw.knots.length<2||raw.knots.length>MAX_KNOTS)throw Error('Unsupported curve document');
  const mode=raw.mode;
  const knots=raw.knots.map(k=>{
    if(!object(k)||typeof k.linked!=='boolean')throw Error('Invalid curve knot');
    return {...readPoint(k,mode),incoming:readPoint(k.incoming,mode),outgoing:readPoint(k.outgoing,mode),linked:k.linked};
  });
  const a=knots[0],z=knots[knots.length-1];
  if(a.x!==0||z.x!==1||(mode==='value'&&(a.y!==0||z.y!==1)))throw Error('Curve endpoints must span the animation');
  if(a.incoming.x!==a.x||a.incoming.y!==a.y||z.outgoing.x!==z.x||z.outgoing.y!==z.y)throw Error('Invalid endpoint handles');
  for(let i=1;i<knots.length;i++){
    const l=knots[i-1],r=knots[i];
    if(r.x-l.x<EPS||l.outgoing.x<l.x||r.incoming.x>r.x||l.outgoing.x>r.incoming.x)throw Error('Non-monotonic curve time');
  }
  if(mode==='speed'&&integral(knots)<=EPS)throw Error('Speed graph must have positive area');
  return {version:1,mode,knots};
}
export function parseCurve(text:string){if(text.length>100000)throw Error('Curve file too large');return validateCurve(JSON.parse(text));}
function polynomial(a:number,b:number,c:number,d:number){return [a,3*(b-a),3*(a-2*b+c),-a+3*b-3*c+d];}
function poly(p:number[],u:number){return p.reduceRight((acc,v)=>acc*u+v,0);}
function coefficients(a:CurveKnot,b:CurveKnot){return {
  x:polynomial(a.x,a.outgoing.x,b.incoming.x,b.x),
  y:polynomial(a.y,a.outgoing.y,b.incoming.y,b.y)
};}
function solveX(x:number[],target:number){
  if(target<=x[0])return 0;if(target>=poly(x,1))return 1;
  let low=0,high=1;for(let i=0;i<40;i++){const mid=(low+high)/2;if(poly(x,mid)<target)low=mid;else high=mid}
  return (low+high)/2;
}
// Integral y(u) dx/du du: exact antiderivative of product polynomials.
function area(a:CurveKnot,b:CurveKnot,u=1){
  const {x,y}=coefficients(a,b);let sum=0;
  for(let i=0;i<4;i++)for(let j=1;j<4;j++)sum+=y[i]*j*x[j]*u**(i+j)/(i+j);
  return sum;
}
function integral(knots:CurveKnot[]){let sum=0;for(let i=1;i<knots.length;i++)sum+=area(knots[i-1],knots[i]);return sum}
export function compileCurve(raw:CurveDocument){
  const {mode,knots}=validateCurve(raw),total=mode==='speed'?integral(knots):1;
  const segments=knots.slice(1).map((r,i)=>({l:knots[i],r,...coefficients(knots[i],r),area:mode==='speed'?area(knots[i],r):0}));
  function sample(t:number,progress:boolean):number{
    if(!finite(t))throw Error('Invalid graph time');
    t=clip(t,0,1);
    if(progress&&(t===0||t===1))return t;
    let prevArea=0;
    for(const s of segments){
      if(t<=s.r.x){
        const u=solveX(s.x,t);
        return progress&&mode==='speed'?clip((prevArea+area(s.l,s.r,u))/total,0,1):poly(s.y,u);
      }
      prevArea+=s.area;
    }
    return progress?1:knots[knots.length-1].y;
  }
  return {progress:(t:number)=>sample(t,true),ordinate:(t:number)=>sample(t,false)};
}
export function linearCurve(mode:CurveDocument['mode']='value'):CurveDocument{
  const y=mode==='value'?0:1,z=1;
  return {version:1,mode,knots:[{x:0,y,incoming:{x:0,y},outgoing:{x:1/3,y:y+(z-y)/3},linked:false},
    {x:1,y:z,incoming:{x:2/3,y:y+2*(z-y)/3},outgoing:{x:1,y:z},linked:false}]};
}
export function curveFromSamples(values:number[],mode:CurveDocument['mode']='value'):CurveDocument{
  if(values.length<2||values.length>MAX_KNOTS)throw Error('Invalid sample count');
  const points=values.map((y,i)=>({x:i/(values.length-1),y}));
  return validateCurve({version:1,mode,knots:points.map((p,i)=>({...p,linked:false,
    incoming:i?lerp(p,points[i-1],1/3):copy(p),outgoing:i<points.length-1?lerp(p,points[i+1],1/3):copy(p)}))});
}
export type GraphPreset='linear'|'ease'|'spring'|'elastic'|'bounce';
export function presetCurve(preset:GraphPreset):CurveDocument{
  const values=Array.from({length:49},(_,i)=>{
    const t=i/48;
    if(i===0||i===48)return t;
    switch(preset){
      case 'linear':return t;
      case 'ease':return t*t*(3-2*t);
      case 'spring':return 1-Math.exp(-6*t)*Math.cos(14*t);
      case 'elastic':return 1-Math.exp(-5*t)*Math.cos(22*t)*(1-t);
      case 'bounce': {
        const n=7.5625,d=2.75;
        if(t<1/d)return n*t*t;
        if(t<2/d){const u=t-1.5/d;return n*u*u+.75;}
        if(t<2.5/d){const u=t-2.25/d;return n*u*u+.9375;}
        const u=t-2.625/d;return n*u*u+.984375;
      }
    }
  });
  return preset==='linear'?linearCurve():curveFromSamples(values);
}
export function insertKnot(raw:CurveDocument,time:number):CurveDocument{
  const c=validateCurve(raw);if(!finite(time)||c.knots.length===MAX_KNOTS)throw Error('Cannot add graph point');
  const i=c.knots.findIndex(k=>k.x>time);
  if(i<=0||time-c.knots[i-1].x<EPS||c.knots[i].x-time<EPS)throw Error('Choose a time between existing points');
  const a=c.knots[i-1],b=c.knots[i],u=solveX(coefficients(a,b).x,time);
  const p=lerp(a,a.outgoing,u),q=lerp(a.outgoing,b.incoming,u),r=lerp(b.incoming,b,u);
  const s=lerp(p,q,u),v=lerp(q,r,u),w=lerp(s,v,u);
  a.outgoing=p;b.incoming=r;
  c.knots.splice(i,0,{...w,incoming:s,outgoing:v,linked:true});
  return validateCurve(c);
}
export function removeKnot(raw:CurveDocument,index:number):CurveDocument{
  const c=validateCurve(raw);if(!Number.isInteger(index)||index<=0||index>=c.knots.length-1)throw Error('Cannot delete endpoint');
  const a=c.knots[index-1],b=c.knots[index+1];
  const mid=(a.x+b.x)/2;
  a.outgoing.x=Math.min(a.outgoing.x,mid);b.incoming.x=Math.max(b.incoming.x,mid);
  c.knots.splice(index,1);return validateCurve(c);
}
function boundsY(c:CurveDocument,n:number){if(!finite(n))throw Error('Invalid graph value');return clip(n,c.mode==='speed'?0:-LIMIT,LIMIT)}
export function moveKnot(raw:CurveDocument,index:number,value:CurvePoint):CurveDocument{
  const c=validateCurve(raw),p=c.knots[index];if(!p||!finite(value.x))throw Error('Invalid graph point');
  const first=index===0,last=index===c.knots.length-1;
  const lo=first?0:c.knots[index-1].x+EPS,hi=last?1:c.knots[index+1].x-EPS;
  const x=first?0:last?1:clip(value.x,lo,hi),y=c.mode==='value'&&(first||last)?p.y:boundsY(c,value.y);
  const dx=x-p.x,dy=y-p.y;p.x=x;p.y=y;
  p.incoming=first?copy(p):{x:clip(p.incoming.x+dx,c.knots[index-1].outgoing.x,x),y:boundsY(c,p.incoming.y+dy)};
  p.outgoing=last?copy(p):{x:clip(p.outgoing.x+dx,x,c.knots[index+1].incoming.x),y:boundsY(c,p.outgoing.y+dy)};
  if(!first&&c.knots[index-1].outgoing.x>x){p.incoming.x=x;c.knots[index-1].outgoing.x=x;}
  if(!last&&c.knots[index+1].incoming.x<x){p.outgoing.x=x;c.knots[index+1].incoming.x=x;}
  return validateCurve(c);
}
export function moveHandle(raw:CurveDocument,index:number,side:'incoming'|'outgoing',value:CurvePoint):CurveDocument{
  const c=validateCurve(raw),p=c.knots[index],prev=c.knots[index-1],next=c.knots[index+1];
  if(!p||!finite(value.x)||side==='incoming'&&!prev||side==='outgoing'&&!next)throw Error('Unavailable curve handle');
  const h={x:side==='incoming'?clip(value.x,prev.outgoing.x,p.x):clip(value.x,p.x,next.incoming.x),y:boundsY(c,value.y)};
  p[side]=h;
  if(p.linked&&prev&&next){
    // Preserve opposite handle length when possible but enforce legal domain.
    const other=side==='incoming'?'outgoing':'incoming',v=p[other];
    const dx=h.x-p.x,dy=h.y-p.y,length=Math.hypot(dx,dy),old=Math.hypot(v.x-p.x,v.y-p.y);
    if(length>EPS){const ratio=old/length,opp={x:p.x-dx*ratio,y:p.y-dy*ratio};
      const bound=other==='incoming'?prev.outgoing.x:next.incoming.x;
      let factor=1;
      if(other==='incoming'&&opp.x<bound||other==='outgoing'&&opp.x>bound)factor=Math.min(factor,(bound-p.x)/(opp.x-p.x));
      const low=c.mode==='speed'?0:-LIMIT,high=LIMIT;
      if(opp.y<low||opp.y>high)factor=Math.min(factor,((opp.y<low?low:high)-p.y)/(opp.y-p.y));
      p[other]=lerp(p,opp,clip(factor,0,1));
    }
  }
  return validateCurve(c);
}
export function setLinked(raw:CurveDocument,index:number,linked:boolean){
  const c=validateCurve(raw);if(!c.knots[index])throw Error('Invalid graph knot');
  c.knots[index].linked=linked;return c;
}
export function reverseCurve(raw:CurveDocument):CurveDocument{
  const c=validateCurve(raw),transform=(p:CurvePoint)=>({x:1-p.x,y:c.mode==='value'?1-p.y:p.y});
  return validateCurve({...c,knots:c.knots.reverse().map(k=>({...transform(k),incoming:transform(k.outgoing),outgoing:transform(k.incoming),linked:k.linked}))});
}
// Map a new graph type to a sensible editable default rather than mislabel
// value ordinates as speed. Existing work remains in Undo history.
export function changeCurveMode(mode:CurveDocument['mode']){return linearCurve(mode);}
