'use client';
import {useId} from 'react';
import {normalizeRedirectUrl} from '@/lib/redirect-url';
export interface RedirectTargetDraft {id:string;url:string;startTime?:string;endTime?:string}
export interface RedirectPolicyDraft {version:1;mode:'rotation'|'schedule';targets:RedirectTargetDraft[]}
interface Props {value:RedirectPolicyDraft|null;onChange:(value:RedirectPolicyDraft|null)=>void;fallbackUrl:string;onFallbackChange:(url:string)=>void}
const field='w-full px-4 py-2.5 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';
export function CampaignRedirectEditor({value,onChange,fallbackUrl,onFallbackChange}:Props){
 const id=useId();
 const update=(index:number,patch:Partial<RedirectTargetDraft>)=>{if(value)onChange({...value,targets:value.targets.map((t,i)=>i===index?{...t,...patch}:t)});};
 const changeMode=(mode:string)=>{
  if(mode==='single'){if(value?.targets[0]?.url)onFallbackChange(value.targets[0].url);onChange(null);return;}
  const targets=value?.targets.length?value.targets:[{id:crypto.randomUUID(),url:fallbackUrl}];
  onChange({version:1,mode:mode as RedirectPolicyDraft['mode'],targets:targets.map((t,i)=>mode==='schedule'?{...t,startTime:t.startTime??(i===0?'00:00':i===1?'13:00':''),endTime:t.endTime??(i===0?'13:00':i===1?'00:00':'')}:{id:t.id,url:t.url})});
 };
 return <section className="space-y-4" aria-label="Trang đích sau kết nối">
  <div><label htmlFor={id+'-mode'} className="block text-sm font-medium text-slate-700 mb-2">Cách chọn trang đích</label>
   <select id={id+'-mode'} value={value?.mode??'single'} onChange={e=>changeMode(e.target.value)} className={field}>
    <option value="single">Một link cố định</option><option value="rotation">Luân phiên theo phiên của từng thiết bị</option><option value="schedule">Theo khung giờ</option>
   </select>
   <p className="text-xs text-slate-500 mt-2">{value?.mode==='rotation'?'Phiên mới lần lượt mở link 1 → 2 → 3 rồi lặp lại. Bấm lại hoặc tải lại trang giữ nguyên link.':value?.mode==='schedule'?'Giờ Việt Nam (UTC+7). Giờ kết thúc không bao gồm; 00:00 là đầu ngày kế tiếp khi khung giờ đi qua đêm. Các khung giờ không được trùng nhau.':'Người dùng được chuyển tới link này sau khi hệ thống xác nhận kết nối.'}</p>
  </div>
  {value&&<div className="space-y-3">{value.targets.map((target,index)=><div key={target.id} className="rounded-xl border border-slate-200 p-4 space-y-3">
   <div className="flex items-center justify-between"><label htmlFor={id+'-url-'+index} className="text-sm font-medium text-slate-700">Link {index+1}</label><button type="button" disabled={value.targets.length===1} onClick={()=>onChange({...value,targets:value.targets.filter((_,i)=>i!==index)})} className="text-xs text-red-600 disabled:text-slate-300" aria-label={'Xóa link '+(index+1)}>Xóa</button></div>
   <input id={id+'-url-'+index} value={target.url} required maxLength={2048} onChange={e=>update(index,{url:e.target.value})} onBlur={()=>{const url=normalizeRedirectUrl(target.url);if(url)update(index,{url});}} className={field} placeholder="https://example.com/" />
   {value.mode==='schedule'&&<div className="grid grid-cols-2 gap-3">
    <div><label htmlFor={id+'-start-'+index} className="block text-xs text-slate-600 mb-1">Từ giờ — link {index+1}</label><input id={id+'-start-'+index} type="time" required value={target.startTime??''} onChange={e=>update(index,{startTime:e.target.value})} className={field}/></div>
    <div><label htmlFor={id+'-end-'+index} className="block text-xs text-slate-600 mb-1">Đến giờ — link {index+1}</label><input id={id+'-end-'+index} type="time" required value={target.endTime??''} onChange={e=>update(index,{endTime:e.target.value})} className={field}/></div>
   </div>}
  </div>)}<button type="button" disabled={value.targets.length>=3} className="rounded-lg border border-blue-200 px-3 py-2 text-sm font-medium text-blue-700 disabled:text-slate-400 disabled:border-slate-200" onClick={()=>{if(value.targets.length<3)onChange({...value,targets:[...value.targets,{id:crypto.randomUUID(),url:'',...(value.mode==='schedule'?{startTime:value.targets.length===1?value.targets[0].endTime??'':'',endTime:value.targets.length===1?'00:00':''}:{})}]});}}>Thêm link</button><span className="ml-3 text-xs text-slate-500">Tối đa 3 link</span></div>}
  {!value&&<div><label htmlFor={id+'-fallback'} className="block text-sm font-medium text-slate-700 mb-2">URL chuyển hướng sau kết nối</label><input id={id+'-fallback'} value={fallbackUrl} maxLength={2048} onChange={e=>onFallbackChange(e.target.value)} onBlur={()=>{const url=normalizeRedirectUrl(fallbackUrl);if(url)onFallbackChange(url);}} className={field} placeholder="https://stbook.vn/"/><p className="text-xs text-slate-500 mt-1">Có thể dán tên miền; hệ thống tự chuẩn hóa thành URL đầy đủ.</p></div>}
  {value?.mode==='schedule'&&<p className="text-xs text-slate-500">Ngoài các khung giờ đã chọn, hệ thống dùng link 1.</p>}

  <p className="text-xs text-slate-500">Hệ thống tự đồng bộ các tên miền đích hợp lệ vào danh sách cho phép truy cập trước xác thực. Việc đồng bộ chạy nền sau khi lưu.</p>
 </section>;
}
