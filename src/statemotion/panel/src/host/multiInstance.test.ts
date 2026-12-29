import assert from 'node:assert/strict';
import {installDom,TestElement} from '../testing/dom.ts';
import {UxpHostBridge} from './uxpHost.ts';
import {PremiereAdapter} from './premiereAdapter.ts';
import {InspectorView} from '../ui/inspector.ts';
import {BUNDLED_PRESETS} from '../starter/bundledPresets.ts';
import {BINDINGS} from '../../../../../shared/generated/parameterBindings.ts';
let commits=0,locked=false,created=0;
const index=(id:string)=>BINDINGS.findIndex(b=>b.logicalId===id);
class PointF{constructor(public x:number,public y:number){}}
class Color{constructor(public red:number,public green:number,public blue:number,public alpha=1){}}
function effect(opacity:number){
 const values=BINDINGS.map(b=>b.nativeType==='POPUP'?Number(b.defaultVal)+1:b.nativeType==='POINT'?new PointF(50,50):b.nativeType==='ANGLE'?Number(b.defaultVal)*180/Math.PI:b.nativeType==='COLOR'?new Color(1,1,1):b.defaultVal);
 values[index('transform.opacity.a')]=opacity;
 return {values,getMatchName:async()=> 'AE.io.github.anmol2k5.statemotion.effect',getParamCount:()=>BINDINGS.length,getParam(i:number){return {
  displayName:BINDINGS[i].wireName,getStartValue:async()=>({value:{value:values[i]}}),createKeyframe(v:unknown){assert.ok(locked);return v;},createSetValueAction(v:never){assert.ok(locked);return {run:()=>values[i]=v};},
 }}};
}
const first=effect(30),second=effect(80),components=[first,second];
const chain={getComponentCount:()=>components.length,getComponentAtIndex:(i:number)=>components[i],createAppendComponentAction:(next:ReturnType<typeof effect>)=>({run:()=>components.push(next)}),createRemoveComponentAction:(old:ReturnType<typeof effect>)=>({run:()=>components.splice(components.indexOf(old),1)})};
const item={createAddVideoTransitionAction(){throw Error('Not used');},createRemoveVideoTransitionAction(){throw Error('Not used');},getComponentChain:async()=>chain};
const project={getActiveSequence:async()=>({getSelection:async()=>({getTrackItems:async()=>[item]})}),
 lockedAccess:(f:()=>void)=>{locked=true;try{f();}finally{locked=false;}},
 executeTransaction:(f:any)=>{assert.ok(locked);const actions:any[]=[];f({addAction:(a:unknown)=>{actions.push(a);return true;}});actions.forEach(a=>a.run());commits++;return true;},
};
const bridge=new UxpHostBridge({Project:{getActiveProject:async()=>project},VideoFilterFactory:{createComponent:async()=>{created++;return effect(100);}},PointF,Color} as never);
const adapter=new PremiereAdapter(bridge);
const ambiguous=await adapter.detectSelection();assert.equal(ambiguous.supported.length,0);assert.equal(ambiguous.multipleInstances?.[0].targets.length,2);
const noChoice=await adapter.applyPresetToSelection(BUNDLED_PRESETS[0]);assert.equal(noChoice.applied.length,0);assert.equal(created,0);assert.equal(commits,0);
const [a,b]=ambiguous.multipleInstances![0].targets;
const {container}=installDom(),root=container as unknown as TestElement;
const view=new InspectorView(adapter);await view.render(container);
const pick=root.querySelector('[data-action="effect-instance"]')!;assert.ok(pick);assert.equal(root.querySelector('[data-param="transform.opacity.a"]'),null);
pick.value=b.effectId!;await pick.dispatch('change');
const field=root.querySelector('[data-param="transform.opacity.a"]')!;assert.equal(field.value,'80');
field.value='55';await field.dispatch('change');assert.equal(first.values[index('transform.opacity.a')],30);assert.ok(Math.abs(Number(second.values[index('transform.opacity.a')])-55)<1e-9);
assert.equal(commits,1);assert.equal(created,0);
view.dispose();
// Explicit instance removed after choice: do not write another component or insert a new one.
components.pop();
const rejected=await adapter.applyPresetToSelection(BUNDLED_PRESETS[0],[b.clipId],new Map([[b.clipId,b.effectId!]]));
assert.equal(rejected.applied.length,0);assert.equal(created,0);assert.equal(commits,1);
await assert.rejects(adapter.writeParameters(b,{'transform.opacity.a':.2}));
assert.equal(first.values[index('transform.opacity.a')],30);
// Staged action cannot target an effect chain that changed before the lock.
await bridge.beginUndo('stale instance chain');await bridge.writeLogical(a,'transform.opacity.a',.42);
components.push(effect(5));await assert.rejects(bridge.endUndo(),/chain changed/);assert.equal(commits,1);
assert.equal(first.values[index('transform.opacity.a')],30);
console.log('PASS explicit multi-instance picker, no ambiguous preset writes, no stale insertion and project-lock chain fence');
