// Preserve the existing backup limit in UTF-16 units. Valid UTF-8 uses at
// most three bytes per UTF-16 unit, plus an optional BOM.
export const portableTextLimit=4*1024*1024;
export function checkedText(value:unknown,label:string):string {
  if(typeof value!=='string')throw Error(label+' must be a text file');
  if(value.length>portableTextLimit)throw Error(label+' exceeds safety limit');
  return value;
}
