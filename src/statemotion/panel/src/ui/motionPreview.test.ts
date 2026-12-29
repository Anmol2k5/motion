import assert from 'node:assert/strict';
import {installDom,TestElement} from '../testing/dom.ts';
import {LibraryView} from './library.ts';
import {BUNDLED_PRESETS} from '../starter/bundledPresets.ts';
import {createMotionSample} from '../preview/previewCard.ts';

const preset={...BUNDLED_PRESETS[0],parameters:{
 'transition.easing':0,'transition.mode':2,'transition.durationSeconds':1,
 'transform.position.a':{x:0,y:.5},'transform.rotation.b':Math.PI,
 'transform.opacity.a':0,'transform.opacity.b':1,'transform.scaleX.b':2,
}};
const sample=createMotionSample(preset);
assert.equal(sample(0).opacity,0);
assert.deepEqual(sample(.25),{opacity:.5,transform:'translate(45 45) rotate(90) scale(1.5 1)'});
assert.equal(sample(.5).opacity,1);
assert.deepEqual(sample(1),sample(0));
for(const item of BUNDLED_PRESETS){
 const frame=createMotionSample(item)(.4);
 assert.doesNotMatch(frame.transform,/NaN|Infinity/);
 assert.ok(frame.opacity>=0&&frame.opacity<=1);
}

const {container}=installDom(),root=container as unknown as TestElement;
const library={favoritePresetIds:[],collectionIds:[],collections:{},recentlyUsed:[]};
const view=new LibraryView({list:async()=>BUNDLED_PRESETS} as never,()=>library,{
 getSelectionCount:()=>assert.fail('preview must not access the host'),
 onApply:()=>assert.fail('preview must not apply'),onToggleFavorite:()=>{},
});
await view.render(container);
const [first,second]=root.querySelectorAll('.sm-preview');
let stopped=false;
await first.dispatch('click',{stopPropagation(){stopped=true;}});
assert.ok(stopped);
assert.match(first.textContent,/Stop/);
await second.click();
assert.match(first.textContent,/Preview/);
assert.match(second.textContent,/Stop/);
await second.click();
assert.match(second.textContent,/Preview/);
await first.click();
await view.render(container);
assert.match(first.textContent,/Preview/);
console.log('PASS transform sampling, preview isolation, switching and cancellation');
const card=root.querySelector('.sm-card')!;
const [a,b]=card.querySelectorAll('.sm-transport')[0].querySelectorAll('button');
const slider=card.querySelector('input')!;
const svg=card.querySelector("svg")!;
await svg.dispatch("mouseenter");
assert.match(card.querySelector(".sm-preview")!.textContent,/Stop/);
await svg.dispatch("mouseleave");
assert.match(card.querySelector(".sm-preview")!.textContent,/Preview/);
await b.click();
assert.equal(slider.value,'100');
await a.click();
assert.equal(slider.value,'0');
slider.value='50';
await slider.dispatch('input');
assert.equal(card.querySelector('.sm-playhead')!.getAttribute('width'),'60');
const section=root.querySelector('.sm-group')!;
await section.click();
assert.equal(section.getAttribute('aria-expanded'),'false');
await section.click();
assert.equal(section.getAttribute('aria-expanded'),'true');
await root.querySelector('[aria-label="Favorites"]')!.click();
assert.match(root.textContent,/No presets match/);
assert.match(root.textContent,/Favorites · 0/);

// Verify the time readout tracks actual normalized sample duration, while
// endpoint shortcuts display named states rather than ambiguous elapsed time.
const {container:motionContainer}=installDom();
const MotionPreviewClass=(await import('./motionPreview.ts')).MotionPreview;
const {svgFromString}=await import('./components.ts');
const {renderPreviewSvg}=await import('../preview/previewCard.ts');
const slowPreset={...preset,parameters:{...preset.parameters,'transition.durationSeconds':3,'transition.delaySeconds':2}};
const slowSvg=svgFromString(renderPreviewSvg(slowPreset));
const preview=new MotionPreviewClass(),controls=preview.controls(slowSvg,slowPreset);
motionContainer.append(slowSvg,controls.controls,controls.button);
const transport=controls.controls as unknown as TestElement;
const slider2=transport.querySelector('input')!;
const timeLabel=transport.querySelector('.sm-preview-time')!;
assert.match(timeLabel.textContent,/0.00s \/ 5.00s.*scaled/);
slider2.value='50';await slider2.dispatch('input');
assert.match(timeLabel.textContent,/2.50s \/ 5.00s.*scaled/);
const [stateA,stateB]=transport.querySelectorAll('button');
await stateB.click();assert.equal(timeLabel.textContent,'State B');assert.equal(stateB.getAttribute('aria-pressed'),'true');
await stateA.click();assert.equal(timeLabel.textContent,'State A');assert.equal(stateB.getAttribute('aria-pressed'),'false');
preview.stop();
assert.equal(slider2.value,'0');assert.match(timeLabel.textContent,/0.00s/);
console.log('PASS timing-aware schematic sample duration, explicit compression, endpoint and scrub readouts');
