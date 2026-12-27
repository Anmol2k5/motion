/** Adobe documents unique GUIDs for Project and Sequence. Use both; duplicate
 * project copies can carry the same sequence GUID. Never rely on tab title. */
export function sequenceIdentity(project:{guid:unknown},sequence:{guid:unknown}):string{
 function id(value:unknown){
  const s=String(value??'');
  if(!s||s==='[object Object]'||s==='undefined')throw Error('Project or sequence identity unavailable');
  return s;
 }
 return JSON.stringify([id(project.guid),id(sequence.guid)]);
}
