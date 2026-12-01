export const statusFields=['speed','cache','total','context','quota','weekly','agents','ttft'];
export const defaultFields=['speed','cache'];
export function validFields(value){return Array.isArray(value)&&value.length>=1&&value.length<=3&&new Set(value).size===value.length&&value.every(x=>statusFields.includes(x));}
export function fieldsForMode(mode,fields){
  if(mode==='custom'&&validFields(fields))return fields;
  return ({usage:['total','cache'],context:['context'],quota:['quota'],speed:['speed']})[mode]??defaultFields;
}
