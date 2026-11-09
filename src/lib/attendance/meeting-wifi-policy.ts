/** Controller-specific adapters must be based on a verified per-AP API, never a global WLAN toggle. */
export type RoomWifiSnapshot=Record<string,unknown>;
export interface RoomWifiAdapter{
 read():Promise<RoomWifiSnapshot>;
 validate():Promise<void>;
 desired(before:RoomWifiSnapshot):RoomWifiSnapshot;
 write(value:RoomWifiSnapshot):Promise<void>;
}
export interface MeetingWifiOwnership{version:1;owners:string[];phase:'prepared'|'active'|'restoring';before:RoomWifiSnapshot;applied:RoomWifiSnapshot}
function canonical(value:unknown):string{
 if(Array.isArray(value))return `[${value.map(canonical).join(',')}]`;
 if(value&&typeof value==='object')return `{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${canonical((value as Record<string,unknown>)[key])}`).join(',')}}`;
 return JSON.stringify(value);
}
const equal=(a:unknown,b:unknown)=>canonical(a)===canonical(b);
// Each top-level key is one atomic controller resource; mixed states are expected after an interrupted multi-resource write.
const recoverable=(current:RoomWifiSnapshot,before:RoomWifiSnapshot,applied:RoomWifiSnapshot)=>Object.keys(current).every(key=>key in before && key in applied && (equal(current[key],before[key])||equal(current[key],applied[key]))) && Object.keys(before).every(key=>key in current) && Object.keys(applied).every(key=>key in current);
/** Persist before every controller mutation. Crash recovery recognizes both sides of each transition. */
export async function reconcileMeetingWifi({owners,previous,adapter,save,assertLease=async()=>{}}:{owners:string[];previous:MeetingWifiOwnership|null;adapter:RoomWifiAdapter;save:(value:MeetingWifiOwnership|null)=>Promise<void>;assertLease?:()=>Promise<void>}):Promise<void>{
 const active=Array.from(new Set(owners)).sort();
 if(!active.length&&!previous)return;
 await assertLease();
 if(active.length){
  await adapter.validate();
  let state=previous;
  if(!state){const before=await adapter.read();state={version:1,owners:active,phase:'prepared',before,applied:adapter.desired(before)};await assertLease();await save(state);}
  const current=await adapter.read();
  if(!equal(current,state.applied)){
   if(!recoverable(current,state.before,state.applied))throw new Error('Room AP configuration changed; ownership retained for review');
   await assertLease();await adapter.write(state.applied);
   if(!equal(await adapter.read(),state.applied))throw new Error('Room AP activation is incomplete; retry scheduled');
  }
  await assertLease();await save({...state,owners:active,phase:'active'});
 }else if(previous){
  const state={...previous,owners:[],phase:'restoring' as const};
  await assertLease();await save(state);
  const current=await adapter.read();
  if(!equal(current,state.before)){
   if(!recoverable(current,state.before,state.applied))throw new Error('Room AP configuration changed; restoration blocked');
   await assertLease();await adapter.write(state.before);
   if(!equal(await adapter.read(),state.before))throw new Error('Room AP restoration is incomplete; retry scheduled');
  }
  await assertLease();await save(null);
 }
}
