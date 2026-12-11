'use client';
import {useEffect,useState,type FormEvent} from 'react';
import {useAuth} from '@/components/auth/AuthProvider';
import {api} from '@/lib/api';
import { PageHeader } from '@/components/ui/operations';
export default function SecurityPage(){
 const {token,canOperate}=useAuth();
 const [status,setStatus]=useState<{available:boolean;enabled:boolean}|null>(null),[password,setPassword]=useState(''),[code,setCode]=useState(''),[setup,setSetup]=useState<{secret:string;uri:string;qrDataUrl?:string}|null>(null),[codes,setCodes]=useState<string[]>([]),[copied,setCopied]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{if(token&&canOperate)api.get<{data:{available:boolean;enabled:boolean}}>('/api/auth/mfa',token).then(result=>setStatus(result.data)).catch(()=>setError('Không đọc được trạng thái MFA.'));},[token,canOperate]);
 async function submit(event:FormEvent){event.preventDefault();if(busy)return;setBusy(true);setError('');
  const action=status?.enabled?'disable':setup?'enable':'begin';
  try{const result=await api.post<{data:{secret?:string;uri?:string;qrDataUrl?:string;recoveryCodes?:string[];token?:string}}>('/api/auth/mfa',{action,password,code},token||undefined);
   if(action==='begin')setSetup({secret:result.data.secret!,uri:result.data.uri!,qrDataUrl:result.data.qrDataUrl});
   else{if(result.data.token)localStorage.setItem('token',result.data.token);setPassword('');setCode('');setSetup(null);if(result.data.recoveryCodes)setCodes(result.data.recoveryCodes);else window.location.reload();}
  }catch(cause){setError(cause instanceof Error?cause.message:'Không thể cập nhật MFA.');}finally{setBusy(false);}
 }
 async function copySecret(){
  if(!setup?.secret)return;
  try{await navigator.clipboard.writeText(setup.secret);setCopied(true);setTimeout(()=>setCopied(false),2000);}catch{}
 }
 if(!canOperate)return <p className="admin-error">Tài khoản không có quyền thiết lập MFA.</p>;
 return <section className="admin-page max-w-xl"><PageHeader eyebrow="Bảo mật" title="Xác thực hai bước" description="Bảo vệ đăng nhập bằng ứng dụng xác thực (Google Authenticator). Mỗi mã chỉ dùng một lần."/>
 {error&&<p role="alert" className="admin-error mb-4">{error}</p>}
 <div className="admin-panel p-5 space-y-4">
 {codes.length>0?<div className="space-y-3"><h2 className="text-base font-semibold text-slate-900">Lưu mã khôi phục</h2><p className="text-sm text-slate-600">Các mã này chỉ xuất hiện một lần. Lưu ở nơi an toàn; mỗi mã chỉ sử dụng được một lần.</p><ul className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs">{codes.map(value=><li key={value}><code>{value}</code></li>)}</ul><button type="button" className="admin-button" onClick={()=>window.location.reload()}>Đã lưu, hoàn tất</button></div>:status?<>
 <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-3"><span className="text-sm font-medium text-slate-700">Trạng thái bảo mật</span><span className="ui-pill" data-tone={status.enabled?'ok':'warn'}>{status.enabled?'MFA đang bật.':'MFA chưa bật.'}</span></div>
 {(!status.available&&!status.enabled)?<p className="text-sm text-slate-600">Chức năng thiết lập MFA chưa được bật trên máy chủ.</p>:<form onSubmit={submit} className="space-y-4">
 {setup&&<div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
  <p className="text-sm font-medium text-slate-800">Bước 1: Quét mã QR bằng Google Authenticator</p>
  <p className="text-xs text-slate-600">Mở ứng dụng Google Authenticator (hoặc ứng dụng TOTP tương thích), chọn dấu <strong>+</strong> → <strong>Quét mã QR</strong>, sau đó nhập mã 6 số bên dưới.</p>
  {setup.qrDataUrl&&<div className="flex justify-center py-2"><div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm"><img src={setup.qrDataUrl} alt="Mã QR xác thực hai bước Google Authenticator" width={220} height={220} className="block h-[220px] w-[220px]" /></div></div>}
  <div className="space-y-1.5 pt-1 border-t border-slate-200">
   <div className="flex items-center justify-between"><span className="text-xs font-medium text-slate-600">Hoặc nhập khóa thiết lập thủ công:</span><button type="button" onClick={copySecret} className="text-xs font-medium text-blue-600 hover:underline">{copied?'Đã sao chép':'Sao chép khóa'}</button></div>
   <code className="block break-all rounded border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 select-all">{setup.secret}</code>
   <p><a href={setup.uri} className="text-xs font-medium text-blue-600 hover:underline">Mở trực tiếp trên ứng dụng xác thực</a></p>
  </div>
 </div>}
 <div className="grid gap-1.5"><label htmlFor="security-password" className="text-sm font-medium text-slate-700">Mật khẩu hiện tại</label><input id="security-password" type="password" value={password} onChange={event=>setPassword(event.target.value)} autoComplete="current-password" required disabled={busy} className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"/></div>
 {(setup||status.enabled)&&<div className="grid gap-1.5"><label htmlFor="security-code" className="text-sm font-medium text-slate-700">{setup?'Bước 2: Nhập mã 6 số từ Google Authenticator':'Mã xác thực hoặc mã khôi phục'}</label><input id="security-code" value={code} onChange={event=>setCode(event.target.value)} autoComplete="one-time-code" inputMode="numeric" placeholder={setup?'000000':''} maxLength={32} required disabled={busy} className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"/></div>}
 <div className="flex items-center gap-2"><button type="submit" className="admin-button admin-button-primary" disabled={busy}>{busy?'Đang xử lý…':status.enabled?'Tắt xác thực hai bước':setup?'Xác nhận bật MFA':'Tạo mã QR thiết lập 2FA'}</button>{setup&&<button type="button" className="admin-button" disabled={busy} onClick={()=>{setSetup(null);setCode('');setError('');}}>Hủy</button>}</div></form>}</>:<p className="text-sm text-slate-500">Đang tải…</p>}
 </div>
 </section>;
}
