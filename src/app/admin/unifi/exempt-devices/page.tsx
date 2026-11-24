'use client';
import {useEffect,useMemo,useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {Plus,ListPlus,Search,Pencil,Trash2,RefreshCw,X} from 'lucide-react';
import {useAuth} from '@/components/auth/AuthProvider';
import {networkFetch} from '@/components/network/client';
import {DeviceExemption,DeviceInput,deviceInput,parseDeviceList} from '@/lib/network/unifi-exempt-policy';
import { Banner, Hint, PageHeader } from '@/components/ui/operations';
const blank:DeviceInput={ownerName:'',deviceName:'',mac:'',enabled:true};
const field='mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900';
const button='inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium disabled:cursor-wait disabled:opacity-50';
export default function ExemptDevicesPage(){
 const params=useSearchParams(),{canAdmin,token}=useAuth();const scope=`${params.get('connectionId')||''}:${params.get('siteId')||''}`;
 const [rows,setRows]=useState<DeviceExemption[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[reload,setReload]=useState(0),[query,setQuery]=useState('');
 const [mode,setMode]=useState<'add'|'edit'|'bulk'|null>(null),[draft,setDraft]=useState<DeviceInput>(blank),[bulk,setBulk]=useState(''),[formError,setFormError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{
  const abort=new AbortController();setLoading(true);setError('');setNotice('');setRows([]);setMode(null);
  networkFetch('/api/unifi/exempt-devices',{signal:abort.signal,cache:'no-store'}).then(async response=>{const j=await response.json();if(!response.ok||!j.success)throw Error(j.error||'Không thể tải danh sách.');if(!abort.signal.aborted)setRows(j.data);}).catch(e=>{if(!abort.signal.aborted)setError(e.message);}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
  return()=>abort.abort();
 },[scope,token,reload]);
 const preview=useMemo(()=>{if(!bulk.trim())return {devices:[] as DeviceInput[],error:''};try{return {devices:parseDeviceList(bulk),error:''};}catch(e){return {devices:[] as DeviceInput[],error:e instanceof Error?e.message:'Danh sách không hợp lệ.'};}},[bulk]);
 const filtered=rows.filter(d=>`${d.ownerName} ${d.deviceName} ${d.mac}`.toLocaleLowerCase('vi').includes(query.toLocaleLowerCase('vi')));
 const open=(value:'add'|'edit'|'bulk',device?:DeviceExemption)=>{setDraft(device?{ownerName:device.ownerName,deviceName:device.deviceName,mac:device.mac,enabled:device.enabled}:blank);setBulk('');setFormError('');setMode(value);};
 const write=async(method:string,path:string,body?:unknown)=>{
  const response=await networkFetch(path,{method,...(body!==undefined?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const j=await response.json();if(!response.ok||!j.success)throw Error(j.error||'Không thể lưu thiết bị.');
 };
 const save=async()=>{
  setFormError('');setBusy(true);
  try{
   if(mode==='bulk'){if(!preview.devices.length||preview.error)throw Error(preview.error||'Hãy nhập danh sách thiết bị.');await write('POST','/api/unifi/exempt-devices',{devices:preview.devices});}
   else {const device=deviceInput(draft);if(mode==='edit')await write('PUT',`/api/unifi/exempt-devices/${encodeURIComponent(device.mac)}`,device);else await write('POST','/api/unifi/exempt-devices',{devices:[device]});}
   setMode(null);setReload(n=>n+1);
  }catch(e){setFormError(e instanceof Error?e.message:'Không thể lưu thiết bị.');}finally{setBusy(false);}
 };
 const change=async(device:DeviceExemption,remove=false)=>{
  setBusy(true);setError('');setNotice('');
  try{await write(remove?'DELETE':'PUT',`/api/unifi/exempt-devices/${encodeURIComponent(device.mac)}`,remove?undefined:{...device,enabled:!device.enabled});setRows(current=>remove?current.filter(d=>d.mac!==device.mac):current.map(d=>d.mac===device.mac?{...d,enabled:!d.enabled}:d));setNotice(remove||device.enabled?'Đã thu hồi miễn xác thực. Quyền WiFi đang được cập nhật.':'Đã duyệt thiết bị. Quyền WiFi sẽ tự cập nhật khi thiết bị kết nối.');}
  catch(e){setError(e instanceof Error?e.message:'Không thể cập nhật thiết bị.');}finally{setBusy(false);}
 };
 return <section className="space-y-5">
  <PageHeader
        eyebrow="UniFi · Truy cập"
        title="Thiết bị miễn xác thực"
        description="MAC tin cậy được vào Internet trên WiFi chiến dịch mà không cần đăng nhập lại."
        actions={<>{canAdmin&&<div className="flex flex-wrap gap-2"><button className={button} disabled={busy||loading||!!error} onClick={()=>open('bulk')}><ListPlus size={17}/>Nhập danh sách</button><button className={button+' !border-blue-600 !bg-blue-600 !text-white'} disabled={busy||loading||!!error} onClick={()=>open('add')}><Plus size={17}/>Thêm thiết bị</button></div>}</>}
      />
  <Banner tone="info"><Hint details="Áp dụng cho controller/site đang chọn. Nhập MAC WiFi thiết bị dùng trên SSID này, kể cả MAC riêng tư. Lần đầu có thể mất vài giây để UniFi nhận diện. Tắt hoặc xóa sẽ buộc xác thực lại trên WiFi chiến dịch.">Nhập đúng MAC WiFi (kể cả MAC riêng tư); hệ thống tự cấp quyền khi thiết bị kết nối.</Hint></Banner>
  {notice&&<p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">{notice}</p>}
  {error&&<div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-red-900"><span>{error}</span><button className={button} disabled={busy} onClick={()=>setReload(n=>n+1)}>Thử lại</button></div>}
  <div className="rounded-xl border border-slate-200 bg-white"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4"><label className="flex items-center gap-2 text-slate-500"><Search size={18}/><input aria-label="Tìm thiết bị miễn xác thực" placeholder="Tìm tên, thiết bị hoặc MAC…" value={query} onChange={e=>setQuery(e.target.value)} className="min-w-64 bg-transparent py-1 text-sm text-slate-900 outline-none"/></label><div className="flex items-center gap-3 text-slate-500"><span>{rows.filter(d=>d.enabled).length} được miễn / {rows.length} thiết bị</span><button aria-label="Làm mới danh sách" className="rounded p-2 hover:bg-slate-100" disabled={busy||loading} onClick={()=>setReload(n=>n+1)}><RefreshCw size={17}/></button></div></div>
   <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-slate-600"><tr>{['Tên người dùng','Thiết bị','Địa chỉ MAC','Trạng thái','Thao tác'].map(h=><th key={h} className="whitespace-nowrap px-5 py-3 font-medium">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{loading?<tr><td colSpan={5} className="p-8 text-center text-slate-500">Đang tải danh sách…</td></tr>:filtered.length?filtered.map(d=><tr key={d.mac}><td className="px-5 py-4 font-medium text-slate-900">{d.ownerName}</td><td className="px-5 py-4">{d.deviceName}</td><td className="whitespace-nowrap px-5 py-4 font-mono text-xs">{d.mac}</td><td className="px-5 py-4"><span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${d.enabled?'bg-emerald-50 text-emerald-700':'bg-slate-100 text-slate-600'}`}>{d.enabled?'Được miễn':'Đã tắt'}</span></td><td className="px-5 py-4">{canAdmin?<div className="flex items-center gap-2"><button aria-label={`Chỉnh sửa ${d.mac}`} className="rounded p-2 hover:bg-slate-100" disabled={busy} onClick={()=>open('edit',d)}><Pencil size={16}/></button><button aria-label={`${d.enabled?'Tắt':'Bật'} miễn xác thực ${d.mac}`} className="ui-btn ui-btn-sm" disabled={busy} onClick={()=>void change(d)}>{d.enabled?'Tắt':'Duyệt'}</button><button aria-label={`Xóa ${d.mac}`} className="rounded p-2 text-red-600 hover:bg-red-50" disabled={busy} onClick={()=>void change(d,true)}><Trash2 size={16}/></button></div>:<span className="text-xs text-slate-400">Chỉ xem</span>}</td></tr>):<tr><td colSpan={5} className="p-10 text-center text-slate-500">{error?'Chưa tải được dữ liệu.':query?'Không có thiết bị phù hợp.':'Chưa có thiết bị miễn xác thực. Thêm MAC rồi duyệt để bắt đầu.'}</td></tr>}</tbody></table></div>
  </div>
  {mode&&<div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"><div role="dialog" aria-modal="true" aria-labelledby="exempt-dialog-title" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"><div className="mb-5 flex items-center justify-between"><h2 id="exempt-dialog-title" className="text-xl font-semibold">{mode==='bulk'?'Nhập danh sách thiết bị':mode==='edit'?'Chỉnh sửa thiết bị':'Thêm thiết bị miễn xác thực'}</h2><button aria-label="Đóng" className="rounded p-2 hover:bg-slate-100" disabled={busy} onClick={()=>setMode(null)}><X size={20}/></button></div>
   <form onSubmit={e=>{e.preventDefault();void save();}} className="space-y-4">{mode==='bulk'?<><label className="block font-medium">Danh sách thiết bị<textarea className={field+' min-h-40 font-mono text-xs'} value={bulk} onChange={e=>setBulk(e.target.value)} placeholder={'Tên;Thiết bị;MAC\nĐinh Công Nhất;Laptop;AA:BB:CC:DD:EE:FF'} /></label><p className="text-sm text-slate-500">Mỗi dòng: Tên; Thiết bị; MAC (CSV hoặc dán từ Excel), tối đa 100 dòng. Chỉ lưu khi mọi dòng hợp lệ.</p>{preview.error?<p role="alert" className="text-sm text-red-600">{preview.error}</p>:preview.devices.length>0&&<div className="rounded-lg bg-slate-50 p-3"><p className="font-medium">{preview.devices.length} thiết bị hợp lệ</p><ul className="mt-2 max-h-32 space-y-1 overflow-auto text-xs text-slate-600">{preview.devices.map(d=><li key={d.mac}>{d.ownerName} · {d.deviceName} · {d.mac}</li>)}</ul></div>}</>:<><label className="block font-medium">Tên người dùng<input autoFocus required maxLength={120} className={field} value={draft.ownerName} onChange={e=>setDraft(d=>({...d,ownerName:e.target.value}))}/></label><label className="block font-medium">Thiết bị<input required maxLength={120} className={field} placeholder="Laptop, điện thoại…" value={draft.deviceName} onChange={e=>setDraft(d=>({...d,deviceName:e.target.value}))}/></label><label className="block font-medium">Địa chỉ MAC<input required className={field+' font-mono'} placeholder="AA:BB:CC:DD:EE:FF" disabled={mode==='edit'} value={draft.mac} onChange={e=>setDraft(d=>({...d,mac:e.target.value}))}/></label>{mode==='edit'&&<label className="flex items-center gap-2"><input type="checkbox" checked={draft.enabled} onChange={e=>setDraft(d=>({...d,enabled:e.target.checked}))}/>Miễn xác thực WiFi</label>}</>}
   {formError&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{formError}</p>}<div className="flex justify-end gap-3 pt-3"><button type="button" className={button} disabled={busy} onClick={()=>setMode(null)}>Hủy</button><button type="submit" className={button+' !border-blue-600 !bg-blue-600 !text-white'} disabled={busy||(mode==='bulk'&&(!preview.devices.length||!!preview.error))}>{busy?'Đang lưu…':mode==='bulk'?'Duyệt và lưu danh sách':mode==='edit'?'Lưu thay đổi':'Lưu và miễn xác thực'}</button></div></form>
  </div></div>}
 </section>;
}
