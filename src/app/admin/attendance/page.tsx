'use client';
import { useCallback, useEffect, useState, Fragment } from 'react';
import Link from 'next/link';
import { Plus, RefreshCw, Pencil, Trash2, Play, Square, ArrowUpRight, Filter, X, Coffee } from 'lucide-react';
import { useAuth } from '@/components/auth/AuthProvider';
import { authenticatedFetch } from '@/lib/api';
import {MeetingWifiStatus} from '@/components/attendance/MeetingWifiStatus';
import { AttendanceDialog, AttendanceExportButton } from '@/components/attendance/AttendanceTools';
import { SESSION_LABELS, meetingDate, vietnamMonthKey, monthLabel } from '@/lib/attendance/presentation';
import { isoToLocalDateTime, localDateTimeToIso } from '@/lib/attendance/constants';
import { getActiveBreak } from '@/lib/attendance/meeting-settings';
import { totalBreakMinutes } from '@/lib/attendance/observations';
import type { AttendanceSessionDto } from '@/types/attendance';
import toast from 'react-hot-toast';
interface Meta {page:number;limit:number;total:number;totalPages:number}
type Action={session:AttendanceSessionDto;kind:'start'|'end'|'delete'|'break'};
export default function AttendanceSessionsPage(){
  const {token,canOperate}=useAuth();
  const [sessions,setSessions]=useState<AttendanceSessionDto[]>([]),[meta,setMeta]=useState<Meta>({page:1,limit:25,total:0,totalPages:1});
  const [search,setSearch]=useState(''),[query,setQuery]=useState(''),[month,setMonth]=useState(''),[status,setStatus]=useState('ALL'),[page,setPage]=useState(1);
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[refresh,setRefresh]=useState(0),[action,setAction]=useState<Action|null>(null),[busy,setBusy]=useState(false);
  const [breakMinutes,setBreakMinutes]=useState(15);
  const [endTimeInput,setEndTimeInput]=useState('');
  useEffect(()=>{const timer=setTimeout(()=>{setQuery(search);setPage(1);},250);return()=>clearTimeout(timer);},[search]);
  useEffect(()=>{
    if(!token)return;
    const controller=new AbortController();setLoading(true);setError('');
    const params=new URLSearchParams({page:String(page),limit:'25'});
    if(status!=='ALL')params.set('status',status);if(month)params.set('month',month);if(query.trim())params.set('search',query.trim());
    authenticatedFetch(`/api/attendance/sessions?${params}`,{signal:controller.signal}).then(async response=>{
      const body=await response.json();if(!response.ok || !body.success)throw new Error(body.error || 'Không tải được danh sách buổi họp.');
      if(controller.signal.aborted)return;
      const next=body.meta || {page,limit:25,total:body.data.length,totalPages:1};
      if(page>next.totalPages){setPage(next.totalPages);return;}
      setSessions(body.data);setMeta(next);
    }).catch(cause=>{if(!controller.signal.aborted)setError(cause.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[token,page,status,month,query,refresh]);
  useEffect(()=>{if(!token)return;const timer=setInterval(()=>setRefresh(value=>value+1),10000);return()=>clearInterval(timer);},[token]);
  const closeAction=useCallback(()=>setAction(null),[]);
  const openEndAction=useCallback((session:AttendanceSessionDto)=>{
    const startMs=Date.parse(session.startTime);
    const defaultEndMs=Number.isNaN(startMs)?Date.now():Math.max(Date.now(),startMs+60000);
    setEndTimeInput(isoToLocalDateTime(new Date(defaultEndMs).toISOString()));
    setAction({session,kind:'end'});
  },[]);
  const openBreakAction=useCallback((session:AttendanceSessionDto)=>{
    setBreakMinutes(15);
    setAction({session,kind:'break'});
  },[]);
  async function execute(extraBody?:Record<string,unknown>){
    if(!action || busy || !canOperate)return;setBusy(true);
    try{
      let payload:Record<string,unknown>={};
      if(action.kind==='start')payload={status:'ACTIVE'};
      else if(action.kind==='end' && action.session.status==='READY')payload={status:'ENDED'};
      else if(action.kind==='end'){
        const isoEnd=localDateTimeToIso(endTimeInput);
        if(!isoEnd)throw new Error('Vui lòng chọn thời gian kết thúc hợp lệ.');
        payload={status:'ENDED',endTime:isoEnd};
      }else if(action.kind==='break'){
        payload=extraBody || {breakDurationMinutes:Number(breakMinutes)};
      }
      const response=await authenticatedFetch(`/api/attendance/sessions/${action.session.id}`,{method:action.kind==='delete'?'DELETE':'PATCH',headers:{'Content-Type':'application/json'},...(action.kind==='delete'?{}:{body:JSON.stringify(payload)})});
      const body=await response.json();if(!response.ok || !body.success)throw new Error(body.error || 'Không thực hiện được thao tác.');
      toast.success(action.kind==='delete'?'Đã xóa buổi họp.':action.kind==='start'?'Đã bắt đầu buổi họp.':action.kind==='break'?(payload.endBreakNow?'Đã kết thúc giờ giải lao.':'Đã thiết lập giờ giải lao.'):'Đã kết thúc buổi họp.');
      setAction(null);setRefresh(v=>v+1);
    }catch(cause){toast.error(cause instanceof Error?cause.message:'Thao tác thất bại.');}finally{setBusy(false);}
  }
  const metrics=[['Buổi họp phù hợp',meta.total],['Đang diễn ra trên trang',sessions.filter(s=>s.status==='ACTIVE').length],['Đại biểu trên trang',sessions.reduce((n,s)=>n+(s.stats?.totalRegistered || 0),0)],['Hiện diện',sessions.reduce((n,s)=>n+(s.stats?.presentCount || 0),0)],['Vắng quá ngưỡng',sessions.reduce((n,s)=>n+(s.stats?.alertAbsentCount || 0),0)]];
  const filterActive=!!(search || month || status!=='ALL');
  const activeBreakForDialog=action?.kind==='break'?getActiveBreak(action.session.breaks):null;
  return <div className="attendance-workspace">
    <header className="attendance-heading"><div><span className="attendance-kicker">Quản lý hội nghị · Theo dõi hiện diện</span><h1>Điểm danh họp</h1><p>Quản lý lịch họp, mẫu điểm danh và trạng thái kết nối WiFi của đại biểu.</p></div><div className="attendance-actions"><button onClick={()=>setRefresh(v=>v+1)} disabled={loading}><RefreshCw />Làm mới</button>{canOperate && <Link href="/admin/attendance/new" className="attendance-button attendance-primary"><Plus />Tạo buổi họp</Link>}</div></header>
    <div className="attendance-filters" role="search" aria-label="Lọc buổi họp">
      <label className="attendance-field search">Tìm kiếm<input type="search" aria-label="Tìm buổi họp" placeholder="Tên buổi họp, địa điểm hoặc SSID" value={search} onChange={e=>setSearch(e.target.value)} /></label>
      <label className="attendance-field">Tháng tổ chức<input type="month" aria-label="Tháng tổ chức" value={month} onChange={e=>{setMonth(e.target.value);setPage(1);}} /></label>
      <label className="attendance-field">Trạng thái<select aria-label="Trạng thái buổi họp" value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="ALL">Tất cả trạng thái</option>{Object.entries(SESSION_LABELS).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      {filterActive && <button onClick={()=>{setSearch('');setQuery('');setMonth('');setStatus('ALL');setPage(1);}}><X />Xóa bộ lọc</button>}
    </div>
    {!error && <dl className="attendance-summary">{metrics.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{loading?'—':value}</dd></div>)}</dl>}
    {error?<div role="alert" className="attendance-error">{error} <button onClick={()=>setRefresh(v=>v+1)}>Thử lại</button></div>:<section className="attendance-panel" aria-label="Danh sách buổi họp" aria-busy={loading}>
      <div className="attendance-panel-title"><h2>Lịch sử buổi họp</h2><span className="attendance-muted"><Filter style={{display:'inline',width:13,height:13,marginRight:6}} />Nhóm theo tháng · Giờ Việt Nam</span></div>
      {loading?<div role="status" className="attendance-empty">Đang tải danh sách buổi họp…</div>:!sessions.length?<div className="attendance-empty"><strong>{filterActive?'Không có buổi họp phù hợp':'Chưa có buổi họp'}</strong>{filterActive?'Điều chỉnh tháng, trạng thái hoặc từ khóa tìm kiếm.':'Tạo buổi họp và liên kết mẫu điểm danh để bắt đầu.'}</div>:<div className="attendance-table-scroll"><table className="attendance-table"><thead><tr><th>Buổi họp / Mẫu hiển thị</th><th>Thời gian</th><th>Mạng WiFi</th><th>Trạng thái</th><th>Đại biểu</th><th>Thao tác</th></tr></thead><tbody>{sessions.map((session,index)=>{
        const key=vietnamMonthKey(session.startTime),previous=index?vietnamMonthKey(sessions[index-1].startTime):'';
        const isOpenEnded=!session.endedAt && String(session.endTime).startsWith('2099-');
        const totalBreakMins=totalBreakMinutes(session.breaks);
        const currentBreak=session.status!=='ENDED'?getActiveBreak(session.breaks):null;
        return <Fragment key={session.id}>{key!==previous && <tr className="attendance-month"><td colSpan={6}>{monthLabel(key)}</td></tr>}<tr>
          <td><Link className="attendance-name" href={`/admin/attendance/${session.id}`}>{session.name}</Link><div className="attendance-muted">{session.location || 'Chưa ghi địa điểm'}</div>{(session.effectiveTemplateId || session.templateId)?<Link className="attendance-muted" href={`/admin/templates/${session.effectiveTemplateId || session.templateId}/preview?screen=attendance_gate`}>{session.templateName || 'Mẫu điểm danh'} ↗</Link>:<span className="attendance-muted">{session.campaignName?'Mẫu từ chiến dịch':'Chưa liên kết mẫu'}</span>}</td>
          <td className="attendance-numbers">{meetingDate(session.startTime)}<div className="attendance-muted">{session.status==='ENDED' || !isOpenEnded?`Đến ${meetingDate(session.endedAt || session.endTime)}`:'Kết thúc khi xác nhận'}</div>{totalBreakMins>0 && <div className="attendance-muted">Giải lao: {totalBreakMins} phút</div>}</td>
          <td>{session.ssid}<div className="attendance-muted">Site {session.unifiSite} · {session.targetApMacs.length?`${session.targetApMacs.length} AP`:'Toàn bộ AP'}</div></td>
          <td><span className="attendance-badge" data-status={session.status}>{SESSION_LABELS[session.status]}</span>{session.manageRoomWifi && <MeetingWifiStatus status={session.wifiStatus}/>} {currentBreak && <div className="attendance-muted" style={{color:'#b45309',fontWeight:600}}>Đang giải lao ({currentBreak.durationMinutes}p)</div>}{session.status==='ACTIVE' && session.stats?.syncHealth!=='healthy' && <div className="attendance-muted">Chờ / lỗi đồng bộ</div>}</td>
          <td className="attendance-numbers"><strong>{session.stats?.totalRegistered || 0}</strong><div className="attendance-muted">{session.stats?.presentCount || 0} hiện diện · {session.stats?.temporaryAbsentCount || 0} mất kết nối</div></td>
          <td><div className="attendance-row-actions"><Link className="attendance-button" aria-label={`Theo dõi ${session.name}`} href={`/admin/attendance/${session.id}`}><ArrowUpRight />{session.status==='ACTIVE'?'Theo dõi':'Chi tiết'}</Link>{canOperate && session.status!=='ENDED' && <button type="button" aria-label={`Giải lao ${session.name}`} onClick={()=>openBreakAction(session)}><Coffee />Giải lao</button>}<AttendanceExportButton id={session.id} />{canOperate && <><Link className="attendance-button" aria-label={`Sửa ${session.name}`} href={`/admin/attendance/${session.id}/edit`}><Pencil />Sửa</Link>{['DRAFT','READY'].includes(session.status) && <button aria-label={`Bắt đầu ${session.name}`} onClick={()=>setAction({session,kind:'start'})}><Play />Bắt đầu</button>}{['READY','ACTIVE'].includes(session.status)?<button aria-label={`Kết thúc ${session.name}`} onClick={()=>openEndAction(session)}><Square />Kết thúc</button>:<button className="attendance-danger" aria-label={`Xóa ${session.name}`} onClick={()=>setAction({session,kind:'delete'})}><Trash2 />Xóa</button>}</>}</div></td>
        </tr></Fragment>;
      })}</tbody></table></div>}
    </section>}
    {!error && <div className="attendance-pagination"><span>{meta.total} buổi họp · Trang {meta.page}/{meta.totalPages}</span><div className="attendance-actions"><button disabled={loading || page<=1} onClick={()=>setPage(p=>p-1)}>Trang trước</button><button disabled={loading || page>=meta.totalPages} onClick={()=>setPage(p=>p+1)}>Trang sau</button></div></div>}
    {action && <AttendanceDialog title={action.kind==='delete'?'Xóa buổi họp':action.kind==='start'?'Bắt đầu giám sát':action.kind==='break'?'Thiết lập giờ giải lao':'Kết thúc buổi họp'} onClose={closeAction} busy={busy}>
      <p><strong>{action.session.name}</strong></p>
      {action.kind==='delete' && <p className="attendance-muted">Sẽ xóa buổi họp và {action.session.stats?.totalRegistered || 0} bản ghi đại biểu, lịch sử hiện diện, nhật ký liên quan. Thao tác không thể hoàn tác.</p>}
      {action.kind==='start' && <p className="attendance-muted">Mẫu đã xuất bản phải bật điểm danh trên cả Mobile, Tablet và PC. Hệ thống sẽ lấy dữ liệu từ UniFi Controller. Khi kích hoạt WiFi phòng họp, thiết bị dùng NXBST-2026 tại T11 sẽ ngắt kết nối và cần kết nối lại. Chờ trạng thái WiFi đã sẵn sàng trước khi mời đại biểu kết nối.</p>}
      {action.kind==='break' && <div style={{display:'grid',gap:12}}>
        <p className="attendance-muted">Trong thời gian nghỉ giải lao, hệ thống tạm dừng đếm thời gian điểm danh và trừ khoảng giải lao khỏi tổng thời gian hiện diện. Khi hết giờ giải lao, hệ thống tự động tiếp tục đếm bình thường.</p>
        {activeBreakForDialog && <div className="attendance-source" style={{margin:0}}>
          <span>Đang trong giờ giải lao ({activeBreakForDialog.durationMinutes} phút, kết thúc lúc {meetingDate(activeBreakForDialog.endedAt)}).</span>
          <button type="button" disabled={busy} onClick={()=>void execute({endBreakNow:true})}>Kết thúc giải lao ngay</button>
        </div>}
        <label className="attendance-field">Thời gian nghỉ giải lao (phút)
          <input type="number" aria-label="Thời gian nghỉ giải lao (phút)" min={1} max={240} required value={breakMinutes} onChange={e=>setBreakMinutes(Math.max(1,Number(e.target.value)||1))} />
        </label>
        <div className="attendance-actions" style={{justifyContent:'flex-start'}}>
          {[10,15,20,30].map(preset=><button key={preset} type="button" onClick={()=>setBreakMinutes(preset)} className={breakMinutes===preset?'attendance-primary':''}>{preset} phút</button>)}
        </div>
      </div>}
      {action.kind==='end' && action.session.status==='READY' && <p>Buổi họp sẵn sàng sẽ kết thúc ngay và ngừng nhận đăng ký. Hệ thống sẽ khôi phục WiFi thường ngày, thu hồi quyền truy cập phòng họp và giữ dữ liệu đã đăng ký. Thao tác không thể hoàn tác.</p>}
      {action.kind==='end' && action.session.status!=='READY' && <div style={{display:'grid',gap:12}}>
        <p className="attendance-muted">Chọn thời gian kết thúc chính thức của phiên họp. Nếu kết thúc muộn hơn thực tế (ví dụ họp xong lúc 12:00 nhưng tới tối mới ấn kết thúc), hãy chọn đúng 12:00 để hệ thống tự động xác minh và chỉ tính thời gian điểm danh trong khung giờ từ lúc bắt đầu ({meetingDate(action.session.startTime)}) đến giờ kết thúc đã chọn.</p>
        <label className="attendance-field">Thời gian kết thúc phiên họp
          <input type="datetime-local" aria-label="Thời gian kết thúc phiên họp" required value={endTimeInput} onChange={e=>setEndTimeInput(e.target.value)} />
        </label>
      </div>}
      <footer><button disabled={busy} onClick={closeAction}>Hủy</button><button disabled={busy} className={action.kind==='delete'?'attendance-danger':'attendance-primary'} onClick={()=>void execute()}>{busy?'Đang xử lý…':'Xác nhận'}</button></footer>
    </AttendanceDialog>}
  </div>;
}
