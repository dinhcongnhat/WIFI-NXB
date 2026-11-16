/** Durable ownership is persisted before any controller mutation. */
export type RoomWifiSnapshot=Record<string,unknown>;
export class MeetingWifiPendingError extends Error {}
export interface RoomWifiAdapter{
 version?:2;
 read():Promise<RoomWifiSnapshot>;
 validate():Promise<void>;
 desired(before:RoomWifiSnapshot):RoomWifiSnapshot;
 write(value:RoomWifiSnapshot):Promise<void>;
 matches?(left:RoomWifiSnapshot,right:RoomWifiSnapshot):boolean;
 canRecover?(current:RoomWifiSnapshot,before:RoomWifiSnapshot,applied:RoomWifiSnapshot):boolean;
 verify?(value:RoomWifiSnapshot):Promise<void>;
}
export interface MeetingWifiOwnership{version:1|2;owners:string[];phase:'prepared'|'active'|'restoring';before:RoomWifiSnapshot;applied:RoomWifiSnapshot;preparedAt?:number;attempts?:number;retryAt?:number;rollbackComplete?:boolean;lastError?:string;consentOwners?:string[]}
function canonical(value:unknown):string{
 if(Array.isArray(value))return `[${value.map(canonical).join(',')}]`;
 if(value&&typeof value==='object')return `{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${canonical((value as Record<string,unknown>)[key])}`).join(',')}}`;
 return JSON.stringify(value);
}
const equal=(a:unknown,b:unknown)=>canonical(a)===canonical(b);
const recoverable=(current:RoomWifiSnapshot,before:RoomWifiSnapshot,applied:RoomWifiSnapshot)=>Object.keys(current).every(key=>key in before&&key in applied&&(equal(current[key],before[key])||equal(current[key],applied[key])))&&Object.keys(before).every(key=>key in current)&&Object.keys(applied).every(key=>key in current);
export async function reconcileMeetingWifi({owners,previous,adapter,save,assertLease=async()=>{}}:{owners:string[];previous:MeetingWifiOwnership|null;adapter:RoomWifiAdapter;save:(value:MeetingWifiOwnership|null)=>Promise<void>;assertLease?:()=>Promise<void>}):Promise<void>{
 const active=Array.from(new Set(owners)).sort(),same=adapter.matches??equal,canRecover=adapter.canRecover??recoverable;
 if(!active.length&&!previous)return;
 await assertLease();
 if(previous&&adapter.version&&previous.version!==adapter.version)throw Error('Có snapshot WiFi phòng họp cũ cần khôi phục trước khi chuyển chính sách.');
 let state=previous;
 if(state?.phase==='restoring'||(!active.length&&state)){
  state={...state!,consentOwners:state!.consentOwners??state!.owners,owners:active,phase:'restoring'};await save(state);const current=await adapter.read();
  if(!same(current,state.before)){if(!canRecover(current,state.before,state.applied))throw Error('Room AP configuration changed; restoration blocked');await assertLease();await adapter.write(state.before);}
  if(!same(await adapter.read(),state.before))throw Error('Room AP restoration is incomplete; retry scheduled');await adapter.verify?.(state.before);await assertLease();
  if(!active.length){await save(null);return;}
  state={...state,rollbackComplete:true};await save(state);
  if((state.attempts??0)>=3)throw Error('Kích hoạt WiFi đã lỗi 3 lần; đã khôi phục mạng thường ngày, cần kiểm tra trước khi thử lại.');
  if((state.retryAt??0)>Date.now())throw Error('Đã khôi phục WiFi thường ngày; đang chờ thử lại kích hoạt phòng họp.');
  state={...state,phase:'prepared',preparedAt:Date.now(),rollbackComplete:false};await save(state);
 }
 if(!active.length)return;
 await adapter.validate();
 if(!state){const before=await adapter.read();state={version:adapter.version??1,owners:active,consentOwners:active,phase:'prepared',preparedAt:Date.now(),before,applied:adapter.desired(before)};await assertLease();await save(state);}
 const current=await adapter.read();if(!canRecover(current,state.before,state.applied))throw Error('Room AP configuration changed; ownership retained for review');
 try{
  if(!same(current,state.applied)){await assertLease();await adapter.write(state.applied);if(!same(await adapter.read(),state.applied))throw Error('Room AP activation is incomplete; retry scheduled');}
  await adapter.verify?.(state.applied);await assertLease();await save({...state,owners:active,consentOwners:Array.from(new Set([...(state.consentOwners??state.owners),...active])).sort(),phase:'active',lastError:undefined});
 }catch(error){
  if(!adapter.version||state.phase==='active')throw error;
  if(error instanceof MeetingWifiPendingError&&Date.now()-(state.preparedAt??Date.now())<45000)throw error;
  const restoring:MeetingWifiOwnership={...state,owners:active,phase:'restoring',attempts:(state.attempts??0)+1,retryAt:Date.now()+60000,lastError:error instanceof Error?error.message:'WiFi activation failed'};
  await assertLease();await save(restoring);
  const partial=await adapter.read();if(!canRecover(partial,state.before,state.applied))throw error;
  await adapter.write(state.before);await adapter.verify?.(state.before);await assertLease();await save({...restoring,rollbackComplete:true});throw error;
 }
}
