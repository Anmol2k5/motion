import assert from 'node:assert/strict';
import {installDom,TestElement} from '../testing/dom.ts';
import {InspectorView} from './inspector.ts';
import {canonicalDefault} from '../domain/parameterValues.ts';
import {BINDINGS} from '../../../../../shared/generated/parameterBindings.ts';
const {container}=installDom();let readFails=false,writeFails=false;const writes:any[]=[];
const state={parameters:Object.fromEntries(BINDINGS.filter(b=>b.stateOwnership!=='metadata').map(b=>[b.logicalId,canonicalDefault(b.logicalId)]))};
const adapter={detectSelection:async()=>({supported:[{clipId:'a'}],unsupported:[]}),readState:async()=>{if(readFails)throw Error('read failure');return state;},getContract:async()=>({schemaVersion:1,bindingRevision:6,parameterCount:72}),writeParameters:async(_c:any,v:any)=>{if(writeFails)throw Error('write failure');writes.push(v);},runSelectionAction:async()=>({applied:['a'],failed:[],skipped:[],reasons:{}})};
const view=new InspectorView(adapter as never);await view.render(container);
const root=container as unknown as TestElement;
for(const id of BINDINGS.filter(b=>b.stateOwnership!=='metadata').map(b=>b.logicalId))assert.ok(root.querySelector(`[data-param="${id}"]`),'missing editable '+id);
const scale=root.querySelector('[data-param="transform.scaleX.a"]')!;scale.value='125.5';await scale.dispatch('change');assert.equal(writes.at(-1)['transform.scaleX.a'],1.255);
writeFails=true;scale.value='33';await scale.dispatch('change');assert.equal(scale.value,'125.5');assert.match(root.textContent,/could not|failed/i);
readFails=true;await view.render(container);assert.match(root.textContent,/could not|unavailable|read/i);assert.equal(root.querySelectorAll('input').length,0);
console.log('PASS complete inspector, canonical conversions, failed write rollback and read failure');
readFails=false;writeFails=false;let captured:any;
const captureView=new InspectorView(adapter as never,{promptName:async()=> 'My captured motion'});
captureView.setRepository({create:async(p:any)=>{captured=p;}} as never);
await captureView.render(container);await root.querySelector('[data-action="capture"]')!.click();
assert.equal(captured.name,'My captured motion');assert.equal(captured.compatibleContract.bindingRevision,6);


 // A/B state actions must be visible directly, without opening a nested
 // Clip actions section. Advanced groups retain expanded/collapsed state
 // across re-reads, and declined actions are never reported as saved.
 let operations=0;
 const quickView=new InspectorView({...adapter,runSelectionAction:async()=>{operations++;return {applied:['a'],failed:[],skipped:[],reasons:{}};}} as never,
  {confirmReset:async()=>false,confirmRemoval:async()=>false});
 await quickView.render(container);
 const quick=root.querySelector('.sm-editor-quick')!;
 assert.ok(quick.querySelector('[data-action="copy-a-b"]'));
 assert.ok(quick.querySelector('[data-action="swap"]'));
 assert.ok(quick.querySelector('[data-action="copy-b-a"]'));
 const workbench=root.querySelector('.sm-workbench')!,toolColumn=workbench.querySelector('.sm-tools')!;
 assert.equal(toolColumn.children[0],quick,'state actions precede numeric controls in the editing workbench');
 assert.ok(toolColumn.querySelector('[data-param="transition.durationSeconds"]'),'timing is immediately accessible beside the canvas');
 assert.ok(toolColumn.querySelector('[data-param="transform.scaleX.a"]'),'transform is immediately accessible beside the canvas');
 assert.deepEqual(toolColumn.querySelectorAll('.sm-accordion-header').map(item=>item.textContent.replace(/^./,'').trim()),['Transition','Motion Blur','Transform','Crop & Mask','Stroke','Glow','Drop Shadow'],'all numeric controls are grouped under the preview');
 assert.deepEqual(workbench.querySelector('.sm-transfers')!.querySelectorAll('.sm-accordion-header').map(item=>item.textContent.replace(/^./,'').trim()),['Copy / Paste','Batch update','Clip actions'],'transfer controls sit alongside preview');
 assert.equal(root.querySelectorAll('.sm-state-parameters').length,2*new Set(BINDINGS.filter(b=>b.logicalId.endsWith('.a')).map(b=>b.logicalId.split('.')[0])).size);
 const transformHeader=()=>root.querySelectorAll('.sm-accordion-header').find(item=>item.textContent.includes('Transform'))!;
 assert.equal(transformHeader().getAttribute('aria-expanded'),'true');
 await transformHeader().click();
 await root.querySelector('[data-action="refresh"]')!.click();
 assert.equal(transformHeader().getAttribute('aria-expanded'),'false','editor view preferences retain across refresh');
 await root.querySelector('[data-action="reset"]')!.click();
 assert.equal(operations,0);assert.match(root.textContent,/Reset canceled/);
 await root.querySelector('[data-action="remove"]')!.click();
 assert.equal(operations,0);assert.match(root.textContent,/Removal canceled/);
 await root.querySelector('[data-action="copy-a-b"]')!.click();
 assert.equal(operations,1);assert.match(root.textContent,/1 updated/);
 console.log('PASS visible A/B actions, remembered sections and truthful cancellation feedback');

state.parameters['transform.scaleX.a']=1.2;
state.parameters['transform.scaleX.b']=0.75;
await quickView.render(container);
const scaleRoutes=()=>root.querySelectorAll('[data-pair="transform.scaleX.a"]');
assert.equal(scaleRoutes().length,3);
await scaleRoutes()[0].click();
assert.deepEqual(writes.at(-1),{'transform.scaleX.b':1.2});
await scaleRoutes()[1].click();
assert.deepEqual(writes.at(-1),{'transform.scaleX.a':0.75,'transform.scaleX.b':1.2});
await scaleRoutes()[2].click();
assert.deepEqual(writes.at(-1),{'transform.scaleX.a':0.75});
await root.querySelector('[data-default="transform.scaleX.a"]')!.click();
assert.deepEqual(writes.at(-1),{'transform.scaleX.a':1});
console.log('PASS per-property A/B transfer, swap and canonical reset');
