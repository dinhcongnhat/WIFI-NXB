'use client';
import {useEffect,useState,type FormEvent} from 'react';
import {useAuth} from '@/components/auth/AuthProvider';
import {api} from '@/lib/api';
import { PageHeader } from '@/components/ui/operations';
export default function SecurityPage(){
 const {token,canOperate}=useAuth();
 const [status,setStatus]=useState<{available:boolean;enabled:boolean}|null>(null),[password,setPassword]=useState(''),[code,setCode]=useState(''),[setup,setSetup]=useState<{secret:string;uri:string}|null>(null),[codes,setCodes]=useState<string[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{if(token&&canOperate)api.get<{data:{available:boolean;enabled:boolean}}>('/api/auth/mfa',token).then(result=>setStatus(result.data)).catch(()=>setError('Không đọc được trạng thái MFA.'));},[token,canOperate]);
 async function submit(event:FormEvent){event.preventDefault();if(busy)return;setBusy(true);setError('');
  const action=status?.enabled?'disable':setup?'enable':'begin';
  try{const result=await api.post<{data:{secret?:string;uri?:string;recoveryCodes?:string[];token?:string}}>('/api/auth/mfa',{action,password,code},token||undefined);
   if(action==='begin')setSetup({secret:result.data.secret!,uri:result.data.uri!});
   else{if(result.data.token)localStorage.setItem('token',result.data.token);setPassword('');setCode('');setSetup(null);if(result.data.recoveryCodes)setCodes(result.data.recoveryCodes);else window.location.reload();}
  }catch(cause){setError(cause instanceof Error?cause.message:'Không thể cập nhật MFA.');}finally{setBusy(false);}
 }
 if(!canOperate)return <p>Tài khoản không có quyền thiết lập MFA.</p>;
 return <section className="admin-page"><PageHeader eyebrow="Bảo mật" title="Xác thực hai bước" description="Bảo vệ đăng nhập bằng ứng dụng xác thực. Mỗi mã chỉ dùng một lần."/>
 {error&&<p role="alert" className="admin-error">{error}</p>}
 {codes.length>0?<div><h2>Lưu mã khôi phục</h2><p>Các mã này chỉ xuất hiện một lần. Lưu ở nơi an toàn; mỗi mã chỉ sử dụng được một lần.</p><ul>{codes.map(value=><li key={value}><code>{value}</code></li>)}</ul><button type="button" className="admin-button" onClick={()=>window.location.reload()}>Đã lưu, hoàn tất</button></div>:status?<>
 <p>{status.enabled?'MFA đang bật.':'MFA chưa bật.'}</p>
 {(!status.available&&!status.enabled)?<p>Chức năng thiết lập MFA chưa được bật trên máy chủ.</p>:<form onSubmit={submit}>
 {setup&&<div><p>Thêm tài khoản trong ứng dụng xác thực bằng khóa sau, rồi nhập mã 6 số.</p><code>{setup.secret}</code><p><a href={setup.uri}>Mở ứng dụng xác thực</a></p></div>}
 <p><label htmlFor="security-password">Mật khẩu hiện tại</label><input id="security-password" type="password" value={password} onChange={event=>setPassword(event.target.value)} autoComplete="current-password" required disabled={busy}/></p>
 {(setup||status.enabled)&&<p><label htmlFor="security-code">Mã xác thực hoặc mã khôi phục</label><input id="security-code" value={code} onChange={event=>setCode(event.target.value)} autoComplete="one-time-code" maxLength={32} required disabled={busy}/></p>}
 <button type="submit" className="admin-button admin-button-primary" disabled={busy}>{busy?'Đang xử lý…':status.enabled?'Tắt xác thực hai bước':setup?'Xác nhận bật MFA':'Thiết lập MFA'}</button></form>}</>:<p>Đang tải…</p>}
 </section>;
}
