'use client';
import {useId} from 'react';
import type {ConnectButtonElement} from '@/types';
import {readConnectCountdown,countdownLabel,MAX_COUNTDOWN_SECONDS} from '@/lib/connect-countdown';
export default function ConnectCountdownControls({element,onChange}:{element:ConnectButtonElement;onChange:(update:Partial<ConnectButtonElement>)=>void}){
 const id=useId(),config=readConnectCountdown(element);
 const input='w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500';
 return <fieldset data-connect-countdown-controls className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-3">
  <legend className="sr-only">Đếm ngược xem quảng cáo</legend>
  <label className="flex items-start gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
   <input data-connect-countdown-enable type="checkbox" checked={config.enabled} onChange={event=>onChange({countdownEnabled:event.target.checked,...(event.target.checked?{countdownSeconds:config.seconds,countdownText:config.text}:{})})} className="mt-0.5 w-4 h-4 rounded text-blue-600 focus:ring-blue-500"/>
   <span>Bật chế độ đếm ngược xem quảng cáo</span>
  </label>
  <p className="text-[11px] leading-relaxed text-slate-500">Kết nối WiFi trong lúc đếm ngược. Hết giờ, khách bấm nút để mở trang đích. Các bước nhập thông tin và đồng ý điều khoản cần hoàn tất trước.</p>
  {config.enabled&&<>
   <div><label htmlFor={id+'-seconds'} className="block mb-1 text-[11px] font-medium text-slate-600">Thời gian chờ (giây)</label>
    <input id={id+'-seconds'} data-connect-countdown-seconds type="number" min={1} max={MAX_COUNTDOWN_SECONDS} step={1} value={config.seconds} onChange={event=>{const value=event.target.valueAsNumber;if(Number.isInteger(value)&&value>=1&&value<=MAX_COUNTDOWN_SECONDS)onChange({countdownSeconds:value});}} className={input}/>
    <p className="mt-1 text-[10px] text-slate-500">Từ 1 đến 300 giây. Mặc định 5 giây.</p>
   </div>
   <div><label htmlFor={id+'-text'} className="block mb-1 text-[11px] font-medium text-slate-600">Chữ khi đang đếm ngược</label>
    <input id={id+'-text'} data-connect-countdown-text type="text" maxLength={160} value={element.countdownText??config.text} onChange={event=>onChange({countdownText:event.target.value})} className={input}/>
    <p className="mt-1 text-[10px] leading-relaxed text-slate-500">Dùng {'{seconds}'} để hiện số giây còn lại. Hết giờ dùng lại nhãn nút ở trên.</p>
   </div>
   <div className="rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-700"><span className="block mb-1 text-[10px] text-slate-500">Nội dung hiển thị</span>{countdownLabel(config.text,config.seconds)}</div>
  </>}
 </fieldset>;
}
