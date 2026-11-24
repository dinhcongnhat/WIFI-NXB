/** Vietnam has a fixed UTC+7 offset (no daylight saving). Servers and the database
 * run in UTC, so every human-facing time must name this zone explicitly. */
export const VIETNAM_TIME_ZONE='Asia/Ho_Chi_Minh';
const VIETNAM_OFFSET_MS=7*3600000;
/** e.g. 11:30:00 17/11/2026 */
export function formatVietnamDateTime(value:Date):string{return value.toLocaleString('vi-VN',{timeZone:VIETNAM_TIME_ZONE,hour12:false});}
/** e.g. 13:30 */
export function formatVietnamTime(value:Date):string{return value.toLocaleTimeString('vi-VN',{timeZone:VIETNAM_TIME_ZONE,hour:'2-digit',minute:'2-digit',hour12:false});}
/** Hour of day (0-23) in Vietnam. */
export function vietnamHour(value:Date):number{return new Date(value.getTime()+VIETNAM_OFFSET_MS).getUTCHours();}
/** `YYYY-MM-DDTHH:mm` for a datetime-local input, always in Vietnam time whatever the browser zone. */
export function isoToVietnamInput(value:string):string{
 const date=new Date(value);if(!Number.isFinite(date.getTime()))return '';
 return new Date(date.getTime()+VIETNAM_OFFSET_MS).toISOString().slice(0,16);
}
/** Interpret a datetime-local value as Vietnam time and return the UTC ISO instant. */
export function vietnamInputToIso(value:string):string{
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value||''))throw new Error('Thời gian không hợp lệ.');
 const date=new Date(`${value.length===16?value+':00':value}+07:00`);
 if(!Number.isFinite(date.getTime()))throw new Error('Thời gian không hợp lệ.');
 return date.toISOString();
}
