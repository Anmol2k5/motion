// StateMotion Preset Panel — original bundled starter preset library.
//
// Original names, descriptions, and values. No commercial preset reproduced.
// Source of truth for the shipped library; .stmpreset files are generated from
// this module (tools/generate-bundled-presets.js) for import/export.

import { FORMAT_ID, PARAMETER_COUNT, BINDING_REVISION } from '../domain/presetSchema.ts';
import type { StateMotionPreset, ParameterValues } from '../domain/presetSchema.ts';

function preset(
  presetId: string,
  name: string,
  description: string,
  category: string,
  tags: string[],
  parameters: ParameterValues,
): StateMotionPreset {
  return {
    formatId: FORMAT_ID,
    schemaVersion: 1,
    presetId,
    name,
    description,
    author: 'StateMotion',
    createdAt: '2026-07-18T00:00:00.000Z',
    modifiedAt: '2026-07-18T00:00:00.000Z',
    tags,
    category,
    collectionIds: [],
    compatibleContract: { schemaVersion: 1, bindingRevision: BINDING_REVISION, parameterCount: PARAMETER_COUNT },
    parameters,
    preview: { kind: 'generated' },
  };
}

export const BUNDLED_PRESETS: StateMotionPreset[] = [
  // ---- Entrances ----
  preset('bundled-soft-arrival', 'Soft Arrival', 'Gentle scale-up fade in.', 'Entrances', ['entrance', 'scale', 'fade'], {
    'transition.easing': 3,
    'transform.scaleX.a': 0.85, 'transform.scaleY.a': 0.85, 'transform.opacity.a': 0,
    'transform.scaleX.b': 1.0, 'transform.scaleY.b': 1.0, 'transform.opacity.b': 1,
  }),
  preset('bundled-quiet-fade', 'Quiet Fade', 'Simple opacity cross from black.', 'Entrances', ['entrance', 'fade'], {
    'transform.opacity.a': 0, 'transform.opacity.b': 1,
  }),
  preset('bundled-rise-up', 'Rise Up', 'Slide upward into place.', 'Entrances', ['entrance', 'slide', 'position'], {
    'transform.position.a': {x:.5,y:1.15}, 'transform.position.b': 'frameCenter', 'transform.opacity.a': 0, 'transform.opacity.b': 1,
  }),

  // ---- Exits ----
  preset('bundled-soft-exit', 'Soft Exit', 'Ease out with a small scale-down.', 'Exits', ['exit', 'scale', 'fade'], {
    'transform.scaleX.a': 1.0, 'transform.scaleY.a': 1.0, 'transform.opacity.a': 1,
    'transform.scaleX.b': 0.9, 'transform.scaleY.b': 0.9, 'transform.opacity.b': 0,
  }),
  preset('bundled-drift-away', 'Drift Away', 'Fade while drifting down.', 'Exits', ['exit', 'slide', 'fade'], {
    'transform.position.a':'frameCenter', 'transform.position.b':{x:.5,y:.8}, 'transform.opacity.a': 1, 'transform.opacity.b': 0,
  }),

  // ---- Slides ----
  preset('bundled-side-glide', 'Side Glide', 'Glide in from the left.', 'Slides', ['slide', 'position'], {
    'transform.position.a': {x:-.2,y:.5}, 'transform.position.b': 'frameCenter',
  }),
  preset('bundled-gentle-push', 'Gentle Push', 'Push forward with mild scale.', 'Slides', ['slide', 'scale'], {
    'transform.scaleX.a': 0.95, 'transform.scaleY.a': 0.95, 'transform.scaleX.b': 1.05, 'transform.scaleY.b': 1.05,
  }),

  // ---- Zooms ----
  preset('bundled-center-bloom', 'Center Bloom', 'Bloom outward from center.', 'Zooms', ['zoom', 'scale', 'entrance'], {
    'transform.scaleX.a': 0.7, 'transform.scaleY.a': 0.7, 'transform.opacity.a': 0,
    'transform.scaleX.b': 1.0, 'transform.scaleY.b': 1.0, 'transform.opacity.b': 1,
  }),
  preset('bundled-focus-pull-in', 'Focus Pull-In', 'Zoom in to draw attention.', 'Zooms', ['zoom', 'scale'], {
    'transform.scaleX.a': 1.2, 'transform.scaleY.a': 1.2, 'transform.scaleX.b': 1.0, 'transform.scaleY.b': 1.0,
  }),

  // ---- Focus ----
  preset('bundled-focus-pull', 'Focus Pull', 'Subtle scale breathe.', 'Focus', ['focus', 'scale'], {
    'transform.scaleX.a': 1.0, 'transform.scaleY.a': 1.0, 'transform.scaleX.b': 1.08, 'transform.scaleY.b': 1.08,
  }),

  // ---- Layout ----
  preset('bundled-slide-over', 'Slide Over', 'Offset position for picture-in-picture feel.', 'Layout', ['layout', 'position'], {
    'transform.position.a': 'frameCenter', 'transform.position.b': {x:.72,y:.5},
  }),

  // ---- Screen ----
  preset('bundled-wipe-spin', 'Wipe Spin', 'Rotate into place.', 'Screen', ['screen', 'rotation'], {
    'transform.rotation.a': -8 * Math.PI / 180, 'transform.rotation.b': 0, 'transform.opacity.a': 0, 'transform.opacity.b': 1,
  }),

  // ---- Titles ----
  preset('bundled-title-drop', 'Title Drop', 'Drop and settle for title cards.', 'Titles', ['title', 'position', 'slide'], {
    'transform.position.a': {x:.5,y:.2}, 'transform.position.b': 'frameCenter',
    'transition.easing':5, 'transition.spring.frequency':1.35, 'transition.spring.damping':.55,
  }),
  preset('bundled-title-glow-rise', 'Title Rise', 'Rise with a gentle scale for lower-thirds.', 'Titles', ['title', 'scale', 'rise'], {
    'transform.position.a':{x:.5,y:.75}, 'transform.position.b':{x:.5,y:.6},
    'transform.scaleX.a': 0.92, 'transform.scaleY.a': 0.92, 'transform.opacity.a': 0,
    'transform.scaleX.b': 1.0, 'transform.scaleY.b': 1.0, 'transform.opacity.b': 1,
  }),

  // ---- Custom ----
  preset('bundled-custom-swap', 'A/B Swap', 'Hard swap between state A and state B.', 'Custom', ['custom', 'swap'], {
    'transition.mode': 0, 'transition.durationSeconds':0, 'transition.delaySeconds':.25,
    'transform.position.a':{x:.4,y:.5}, 'transform.position.b':{x:.6,y:.5},
  }),
  preset('bundled-custom-hold', 'Hold Then Move', 'Hold on A, then transition.', 'Custom', ['custom', 'hold'], {
    'transition.mode':0, 'transition.delaySeconds':.35, 'transition.durationSeconds':.65,
    'transform.scaleX.a':.85, 'transform.scaleY.a':.85, 'transform.scaleX.b':1, 'transform.scaleY.b':1,
  }),
  preset('bundled-custom-organic', 'Organic Custom', 'Custom cubic-bezier with a soft lead-in.', 'Custom', ['custom', 'curve'], {
    'transition.easing': 4,
    'transform.scaleX.a':.9, 'transform.scaleY.a':.9, 'transform.scaleX.b':1, 'transform.scaleY.b':1,
    'transform.opacity.a':0, 'transform.opacity.b':1,
    'transition.curveX1': 0.25, 'transition.curveY1': 0.1,
    'transition.curveX2': 0.25, 'transition.curveY2': 1.0,
  }),

  // ---- Emphasis ----
  preset('bundled-settle-down', 'Settle Down', 'Scale up with spring overshoot that settles into place.', 'Entrances', ['entrance', 'scale', 'spring'], {
    'transition.easing': 5,
    'transition.spring.frequency': 1.2, 'transition.spring.damping': 0.35,
    'transform.scaleX.a': 0.8, 'transform.scaleY.a': 0.8, 'transform.opacity.a': 0,
    'transform.scaleX.b': 1.0, 'transform.scaleY.b': 1.0, 'transform.opacity.b': 1,
  }),
  preset('bundled-quick-emphasis', 'Quick Emphasis', 'Punch in and back for a brief highlight.', 'Focus', ['focus', 'scale', 'emphasis'], {
    'transition.mode': 2,
    'transform.scaleX.a': 1.0, 'transform.scaleY.a': 1.0,
    'transform.scaleX.b': 1.12, 'transform.scaleY.b': 1.12,
  }),
  preset('bundled-full-clip-drift', 'Full-Clip Drift', 'Slow pan across the entire clip duration.', 'Focus', ['focus', 'position', 'drift'], {
    'transition.alignment': 2,
    'transform.position.a':{x:.47,y:.5}, 'transform.position.b':{x:.53,y:.5},
    'transform.scaleX.a': 1.06, 'transform.scaleY.a': 1.06,
    'transform.scaleX.b': 1.06, 'transform.scaleY.b': 1.06,
  }),
];

export const CATEGORIES: string[] = [
  'Entrances', 'Exits', 'Slides', 'Zooms', 'Focus', 'Layout', 'Screen', 'Titles', 'Custom', 'Picture in Picture', 'Fades', 'Reveals', 'Camera', 'Graphics', 'Styles',
];

// Original families use normalized coordinates and radians at every endpoint.
function add(name:string,category:string,description:string,parameters:ParameterValues){
 const slug=name.toLowerCase().replace(/[^a-z0-9]+/g,'-');
 BUNDLED_PRESETS.push(preset('bundled-'+slug,name,description,category,[category.toLowerCase(),...slug.split('-')],parameters));
}
function scale(side:string,value:number){
 return {['transform.scaleX.'+side]:value,['transform.scaleY.'+side]:value};
}
for(const [corner,x,y] of [['NW',.19,.19],['NE',.81,.19],['SW',.19,.81],['SE',.81,.81]] as const){
 const inset={'transform.position.b':{x,y},...scale('b',.29),'transition.durationSeconds':.65,'transition.easing':2};
 const circle={...inset,'crop.left.b':.21875,'crop.right.b':.21875,'crop.cornerRadius.b':1};
 add('Inset '+corner,'Picture in Picture','Shrink into a floating rounded rectangle.',{...inset,'crop.cornerRadius.b':.14,'shadow.opacity.b':.6,'shadow.distance.b':12,'shadow.softness.b':18});
 add('Portrait '+corner,'Picture in Picture','Crop a landscape source into a circular speaker window.',circle);
 add('Return '+corner,'Picture in Picture','Expand a portrait window to full frame.',{...circle,'transition.mode':1,'transition.easing':1});
 add('Badge '+corner,'Picture in Picture','Spring a bordered portrait into the corner.',{...circle,'stroke.enabled.b':true,'stroke.width.b':10,'stroke.color1.b':'#fad992','stroke.color2.b':'#e372aa','transition.easing':5,'transition.spring.damping':.64});
}
for(const [edge,x,y] of [['Left',-1,0],['Right',1,0],['Top',0,-1],['Bottom',0,1]] as const){
 const offset=(distance:number)=>({x:.5+x*distance,y:.5+y*distance});
 for(const exit of [false,true]){
  const side=exit?'b':'a';
  const timing={'transition.alignment':exit?1:0,'transition.easing':exit?1:2,'transition.durationSeconds':.48};
  add((exit?'Dissolve to ':'Drift from ')+edge,'Fades','Short directional move with opacity falloff.',{...timing,['transform.position.'+side]:offset(.13),['transform.opacity.'+side]:0});
  add((exit?'Rush to ':'Rush from ')+edge,'Slides','Full frame slide with shutter sampling.',{...timing,['transform.position.'+side]:offset(1.01),'motionBlur.enabled':true,'motionBlur.samples':8,'motionBlur.shutterAngle':180});
 }
 const mask={['crop.'+edge.toLowerCase()+'.a']:1,'transition.durationSeconds':.8};
 add('Unfold '+edge,'Reveals','Open a cropped edge with soft acceleration.',mask);
 add('Curtain '+edge,'Reveals','Close toward one edge at the end of the clip.',{...mask,'transition.mode':1,'transition.alignment':1});
 add('Ribbon '+edge,'Reveals','Round the leading edge as the image opens.',{...mask,'crop.cornerRadius.a':1,...scale('a',1.18),'transition.easing':2});
 const pan={...scale('a',1.24),...scale('b',1.24),'transition.alignment':2,'transition.easing':0};
 add('Traverse '+edge,'Camera','Pan across a full clip with extra image coverage.',{...pan,'transform.position.a':offset(-.11),'transform.position.b':offset(.11)});
 add('Approach '+edge,'Camera','Push slowly toward an off-centre detail.',{...pan,...scale('a',1),'transform.position.b':offset(-.1)});
 add('Retreat '+edge,'Camera','Pull away from the edge to reveal the full image.',{...pan,...scale('b',1),'transform.position.a':offset(-.1)});
 const enter={'transform.position.a':offset(.62),'transform.opacity.a':0,'transition.durationSeconds':.85};
 add('Kite '+edge,'Graphics','Swing into place from the edge.',{...enter,'transform.rotation.a':(x+y)*.46,'transition.easing':5,'transition.spring.damping':.48});
 add('Skip '+edge,'Graphics','Land with two diminishing bounces.',{...enter,'transition.easing':6,'transition.bounce.count':2});
 add('Stretch '+edge,'Graphics','Expand from a thin strip along the travel axis.',{...enter,...scale('a',.87),[x?'transform.scaleX.a':'transform.scaleY.a']:.08,'transition.easing':2});
}
for(const [name,x,y] of [['NW',.25,.25],['North',.5,.25],['NE',.75,.25],['West',.25,.5],['Centre',.5,.5],['East',.75,.5],['SW',.25,.75],['South',.5,.75],['SE',.75,.75]] as const){
 add('Spotlight '+name,'Screen','Magnify a screen detail and return to the starting view.',{...scale('b',1.8),'transform.position.b':{x:.5+(.5-x)*1.8,y:.5+(.5-y)*1.8},'transition.mode':2,'transition.durationSeconds':2.4});
}
for(const [name,c1,c2] of [['Sunset','#ff9944','#e43877'],['Lagoon','#54f4cb','#187fde'],['Lilac','#c5a7ff','#784aff'],['Polar','#ffffff','#8fa0bb']] as const){
 const frame={...scale('b',.85),'stroke.enabled.b':true,'stroke.color1.b':c1,'stroke.color2.b':c2,'stroke.width.b':14,'crop.cornerRadius.b':.22};
 add(name+' Frame','Styles','Reveal a rounded gradient border and shadow.',{...frame,'shadow.opacity.b':.55,'shadow.distance.b':16,'shadow.softness.b':28});
 add(name+' Pulse','Styles','Pulse a luminous outline and return to full frame.',{...frame,'transition.mode':2,'transition.durationSeconds':1.6,'glow.enabled.b':true,'glow.amount.b':.9,'glow.radius.b':32});
}
