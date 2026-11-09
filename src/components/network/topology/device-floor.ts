import type { Device } from './model';
export type FloorLocation = {value:string;inferred:boolean};
const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').trim();
/** Display location only. Names must never create physical connections. */
export function deviceFloor(node?:Device):FloorLocation|null {
  if(!node)return null;
  const explicit=node.meta?.floor??node.meta?.floorName??node.meta?.location?.floor;
  if(explicit!=null&&String(explicit).trim()){
    const raw=String(explicit).trim(),match=normalize(raw).match(/^(?:(?:tang|floor|t)\s*[-:]?\s*)?(\d+)$/i);
    return {value:match?String(Number(match[1])):raw,inferred:false};
  }
  const name=normalize(node.name);
  const marked=name.match(/(?:\btang\s*|\bfloor\s*|\b(?:HL\s*[-:]?\s*)?T\s*[-:]?\s*)(\d+)\b/i);
  if(marked)return {value:String(Number(marked[1])),inferred:true};
  const legacy=name.match(/\bAP\s*(\d+)\./i);
  if(legacy)return {value:String(Number(legacy[1])),inferred:true};
  // Three/four-digit room numbers: 601 -> 6, 1102 -> 11. No IP/model inference.
  const room=name.match(/^(?:(?:wifi\s*)?(?:(?:phong\s*hop|phong|room|meeting\s*room|p|ap)\s*[.:-]?\s*)?)([1-9]\d{2,3})(?:\s*[-_/]\s*[\w -]+)?$/i);
  return room?{value:String(Math.floor(Number(room[1])/100)),inferred:true}:null;
}
export const floorLabel=(value:string)=>/^\d+$/.test(value)?`Tầng ${value}`:value;
export const compareFloors=(a:string,b:string)=>a.localeCompare(b,'vi',{numeric:true});
export function compareFloorDevices(a:Device,b:Device){
  const number=(n:Device)=>{const name=normalize(n.name);const room=name.match(/\b([1-9]\d{2,3})\b/);const legacy=name.match(/\bAP\s*\d+\.(\d+)/i);return room?Number(room[1]):legacy?Number(legacy[1]):Infinity;};
  return number(a)-number(b)||a.name.localeCompare(b.name,'vi',{numeric:true})||a.id.localeCompare(b.id);
}
