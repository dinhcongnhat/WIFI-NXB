'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, RefreshCw, Pencil, ExternalLink, Play, Square, X, Coffee, Clock, MonitorPlay, Search } from 'lucide-react';
import toast from 'react-hot-toast';
import { authenticatedFetch } from '@/lib/api';
import { useAuth } from '@/components/auth/AuthProvider';
import { MeetingPhaseBar, MeetingKpis, MeetingWifiPill, ApLoadList, SignalBars, MeetingPresentation, PresenceTrend, usePresenceTrend, type RegistrationFilter } from '@/components/attendance/live/MeetingLive';
import { meetingPhase, meetingClocks, clock } from '@/components/attendance/live/meeting-phase';
import { ActionBar, Banner, Hint, OverflowMenu, Panel, StatusPill } from '@/components/ui/operations';
import { useFullscreen } from '@/components/network/topology/useFullscreen';
import type { Tone } from '@/lib/ui/status-labels';
import { AttendanceDialog, AttendanceExportButton } from '@/components/attendance/AttendanceTools';
import { useAttendanceStream } from '@/components/attendance/useAttendanceStream';
import { SESSION_LABELS, REGISTRATION_LABELS, durationLabel, meetingDate } from '@/lib/attendance/presentation';
import { isoToLocalDateTime, localDateTimeToIso } from '@/lib/attendance/constants';
import { getActiveBreak } from '@/lib/attendance/meeting-settings';
import { effectiveDurationSeconds, totalBreakMinutes } from '@/lib/attendance/observations';
import { findDepartmentField } from '@/lib/attendance/identity';
import type { AttendanceSessionDto, AttendanceRegistrationDto, AttendanceLogDto, AttendanceUnregisteredClientDto } from '@/types/attendance';
type Session=AttendanceSessionDto & {registrations:AttendanceRegistrationDto[];logs:AttendanceLogDto[];unregisteredClients:AttendanceUnregisteredClientDto[];guestClients?:Array<{id:string;mac:string;ip:string|null;apMac:string|null;lastSeenAt:string|null;isConnected:boolean}>};
export default function AttendanceLiveDashboardPage(){
  const {id}=useParams<{id:string}>(),router=useRouter();const {token,canOperate}=useAuth();
  const [session,setSession]=useState<Session|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const [search,setSearch]=useState(''),[filter,setFilter]=useState<RegistrationFilter>('ALL'),[selectedId,setSelectedId]=useState<string|null>(null);
  const [action,setAction]=useState<'start'|'end'|'break'|null>(null),[busy,setBusy]=useState(false),[scanning,setScanning]=useState(false);
  const [breakMinutes,setBreakMinutes]=useState(15);
  const [endTimeInput,setEndTimeInput]=useState('');
  const [editing,setEditing]=useState(false),[editName,setEditName]=useState(''),[editMac,setEditMac]=useState(''),[reason,setReason]=useState(''),[editError,setEditError]=useState('');
  const [now,setNow]=useState(Date.now());const sequence=useRef(0),startTriggered=useRef('');
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
  const load=useCallback(async(signal?:AbortSignal)=>{
    const request=++sequence.current;
    try{
      const response=await authenticatedFetch(`/api/attendance/sessions/${id}`,{signal});const body=await response.json();
      if(!response.ok || !body.success)throw new Error(body.error || 'Không tải được buổi họp.');
      if(signal?.aborted || request!==sequence.current)return;
      setSession(body.data);setError('');
    }catch(cause){if(!signal?.aborted && request===sequence.current)setError(cause instanceof Error?cause.message:'Không tải được dữ liệu.');}
    finally{if(!signal?.aborted)setLoading(false);}
  },[id]);
  useEffect(()=>{if(!token)return;const controller=new AbortController();setLoading(true);void load(controller.signal);return()=>controller.abort();},[load,token]);
  const connected=useAttendanceStream(id,!!token && (session?.status==='ACTIVE' || session?.status==='READY'),data=>{setSession(data);setError('');},()=>router.push('/admin/attendance'));
  useEffect(()=>{
    if(!token || (session?.status!=='ACTIVE' && session?.status!=='READY') )return;
    const controller=new AbortController(),timer=setInterval(()=>void load(controller.signal),5000);
    return()=>{clearInterval(timer);controller.abort();};
  },[token,session?.status,connected,load]);
  const closeAction=useCallback(()=>setAction(null),[]),closeDetails=useCallback(()=>{setSelectedId(null);setEditing(false);setEditError('');},[]);
  const openEndDialog=useCallback(()=>{
    const sMs=session?.startTime?Date.parse(session.startTime):NaN;
    const defaultEndMs=Number.isNaN(sMs)?Date.now():Math.max(Date.now(),sMs+60000);
    setEndTimeInput(isoToLocalDateTime(new Date(defaultEndMs).toISOString()));
    setAction('end');
  },[session?.startTime]);
  const openBreakDialog=useCallback(()=>{
    setBreakMinutes(15);
    setAction('break');
  },[]);
  async function transition(extraBody?:Record<string,unknown>){
    if((!action && !extraBody) || busy || !canOperate)return;setBusy(true);
    try{
      let payload:Record<string,unknown>={};
      if(extraBody){
        payload=extraBody;
      }else if(action==='start'){
        payload={status:'ACTIVE'};
      }else if(action==='end' && session?.status==='READY'){
        payload={status:'ENDED'};
      }else if(action==='end'){
        const isoEnd=localDateTimeToIso(endTimeInput);
        if(!isoEnd)throw new Error('Vui lòng chọn thời gian kết thúc hợp lệ.');
        payload={status:'ENDED',endTime:isoEnd};
      }else if(action==='break'){
        payload={breakDurationMinutes:Number(breakMinutes)};
      }
      const response=await authenticatedFetch(`/api/attendance/sessions/${id}`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});const body=await response.json();
      if(!response.ok || !body.success)throw new Error(body.error || 'Không thay đổi được trạng thái.');
      setAction(null);await load();toast.success(action==='break' || extraBody?.endBreakNow?(payload.endBreakNow?'Đã kết thúc giờ giải lao.':'Đã thiết lập giờ giải lao.'):'Đã cập nhật trạng thái buổi họp.');
    }catch(cause){toast.error(cause instanceof Error?cause.message:'Thao tác thất bại.');}finally{setBusy(false);}
  }
  const scan=useCallback(async()=>{
    if(scanning || !canOperate)return;setScanning(true);
    try{const response=await authenticatedFetch('/api/attendance/monitor/tick',{method:'POST'});const body=await response.json();if(!response.ok || !body.success)throw new Error(body.error || 'Không thực hiện được đồng bộ.');await load();}
    catch(cause){toast.error(cause instanceof Error?cause.message:'Không đồng bộ được.');}finally{setScanning(false);}
  },[scanning,canOperate,load]);
  useEffect(()=>{
    if(!token || session?.status!=='READY')return;
    const sMs=Date.parse(session.startTime);
    if(!Number.isFinite(sMs) || now<sMs || startTriggered.current===session.id)return;
    startTriggered.current=session.id;
    if(canOperate)void scan();else void load();
  },[token,session?.id,session?.status,session?.startTime,now,canOperate,scan,load]);
  const registrations=session?.registrations || [],selected=registrations.find(r=>r.id===selectedId);
  async function saveAttendee(){
    if(!selected || !canOperate || busy)return;setBusy(true);setEditError('');
    try{
      const response=await authenticatedFetch(`/api/attendance/sessions/${id}/registrations`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({registrationId:selected.id,displayName:editName.trim(),newMac:editMac.trim(),reason:reason.trim()})});const body=await response.json();
      if(!response.ok || !body.success)throw new Error(body.error || 'Không lưu được thông tin.');
      setEditing(false);await load();toast.success('Đã cập nhật đại biểu.');
    }catch(cause){setEditError(cause instanceof Error?cause.message:'Không lưu được thông tin.');}finally{setBusy(false);}
  }
  const presentRef=useRef<HTMLDivElement>(null);const presentation=useFullscreen(presentRef);
  const trend=usePresenceTrend(session?.stats?.presentCount,id);
  if(loading)return <div className="attendance-workspace"><div role="status" className="attendance-empty">Đang tải buổi họp…</div></div>;
  if(!session)return <div className="attendance-workspace"><div role="alert" className="attendance-error">{error || 'Không tìm thấy buổi họp.'}</div><Link className="attendance-button" href="/admin/attendance"><ArrowLeft />Danh sách buổi họp</Link></div>;
  const active=session.status==='ACTIVE',stats=session.stats;
  const isOpenEnded=!session.endedAt && String(session.endTime).startsWith('2099-');
  const startMs=Date.parse(session.startTime);
  const preStartRemainingSecs=session.status!=='ENDED' && startMs>now?Math.ceil((startMs-now)/1000):0;
  const currentBreak=session.status!=='ENDED'?getActiveBreak(session.breaks,new Date(now)):null;
  const breakRemainingSecs=currentBreak?Math.max(0,Math.ceil((Date.parse(currentBreak.endedAt)-now)/1000)):0;
  const totalBreakMins=totalBreakMinutes(session.breaks);
  const lastSync=stats?.lastSyncTime?Date.parse(stats.lastSyncTime):0,age=lastSync?Math.max(0,Math.floor((now-lastSync)/1000)):null;
  const health=!active?'inactive':stats?.syncHealth==='error'?'error':!connected || age===null || age>15?'warning':stats?.syncHealth || 'warning';
  const healthTone:Tone=health==='error'?'crit':health==='warning'?'warn':health==='healthy'?'ok':'neutral';
  const phase=meetingPhase({status:session.status,startMs,now,inBreak:!!currentBreak});
  const clocks=meetingClocks({status:session.status,startMs,endMs:Date.parse(session.endTime),endedMs:session.endedAt?Date.parse(session.endedAt):NaN,openEnded:isOpenEnded,now,currentBreak});
  const filtered=registrations.filter(r=>(filter==='ALL' || r.status===filter) && (!search.trim() || `${r.displayName} ${r.identityValue} ${r.primaryMac} ${Object.values(r.formAnswers || {}).join(' ')}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi'))));
  const departmentFieldId=findDepartmentField(session.formSchema || [])?.id;
  const templateId=session.effectiveTemplateId || session.templateId;
  const statusTone=(status:string):Tone=>status==='PRESENT'?'ok':status==='TEMPORARY_ABSENT'?'warn':status==='ALERT_ABSENT'?'crit':'neutral';
  const sessionTone:Tone=session.status==='ACTIVE'?'ok':session.status==='READY'?'info':session.status==='DRAFT'?'warn':'neutral';
  const live=['READY','ACTIVE'].includes(session.status);
  const resolveApName=(apMac?:string|null)=>{
    const norm=apMac?.trim().toLowerCase();
    if(!norm)return null;
    return session.targetAps?.find(ap=>ap.mac.trim().toLowerCase()===norm)?.name || apMac;
  };
  const singleRoomApName=session.manageRoomWifi && session.targetApMacs.length===1
    ? resolveApName(session.targetApMacs[0])
    : null;
  return <div className="attendance-workspace meeting-live">
    <Link className="attendance-muted" href="/admin/attendance" style={{display:'inline-flex',alignItems:'center',gap:6,textDecoration:'none',fontSize:14}}><ArrowLeft />Danh sách buổi họp</Link>
    <header className="attendance-heading">
      <div className="min-w-0">
        <StatusPill tone={sessionTone}>{SESSION_LABELS[session.status]}</StatusPill>
        <h1>{session.name}</h1>
        <p>{session.location || 'Chưa ghi địa điểm'} · {meetingDate(session.startTime)}{session.status==='ENDED' || !isOpenEnded?` – ${meetingDate(session.endedAt || session.endTime)}`:' · kết thúc khi xác nhận'}{totalBreakMins>0?` · giải lao ${totalBreakMins} phút`:''}</p>
      </div>
      <div className="attendance-actions">
        <button type="button" className="ui-btn meeting-secondary" onClick={()=>void presentation.toggle()}><MonitorPlay />Trình chiếu</button>
        {canOperate && <ActionBar>
          {!active && session.status!=='ENDED' && <button className="ui-btn ui-btn-primary" onClick={()=>setAction('start')}><Play />Bắt đầu</button>}
          {session.status!=='ENDED' && <button type="button" className="ui-btn" onClick={openBreakDialog}><Coffee />Giải lao</button>}
          {live && <button className="ui-btn ui-btn-danger" onClick={openEndDialog}><Square />Kết thúc</button>}
        </ActionBar>}
        <OverflowMenu>
          <button type="button" onClick={()=>void load()}><RefreshCw />Làm mới</button>
          <AttendanceExportButton id={id} />
          {canOperate && <Link href={`/admin/attendance/${id}/edit`}><Pencil />Sửa buổi họp</Link>}
          <button type="button" className="meeting-mobile-only" onClick={()=>void presentation.toggle()}><MonitorPlay />Trình chiếu</button>
        </OverflowMenu>
      </div>
    </header>

    <MeetingPhaseBar phase={phase} clocks={clocks} />

    {error && <Banner tone="crit" role="alert" action={<button type="button" className="ui-btn ui-btn-sm" onClick={()=>void load()}>Thử lại</button>}>{error}</Banner>}
    {preStartRemainingSecs>0 && live && <Banner tone="warn" role="status" icon={<Clock />}><strong>Đang mở điểm danh sớm.</strong> Bắt đầu tính giờ lúc {meetingDate(session.startTime)}.</Banner>}
    {currentBreak && <Banner tone="warn" role="status" icon={<Coffee />} action={canOperate?<button type="button" className="ui-btn ui-btn-sm" disabled={busy} onClick={()=>void transition({endBreakNow:true})}>Kết thúc giải lao ngay</button>:undefined}><strong>Đang giải lao {currentBreak.durationMinutes} phút.</strong> Tạm dừng tính giờ, tự tiếp tục lúc {meetingDate(currentBreak.endedAt)}.</Banner>}

    <section aria-label="Nguồn dữ liệu" className="meeting-source">
      {session.manageRoomWifi && <MeetingWifiPill status={session.wifiStatus} />}
      {active ? <span className="ui-stamp" data-tone={healthTone}><span className="ui-dot" data-tone={healthTone} aria-hidden="true" />UniFi · {age===null?'chưa đồng bộ':`đồng bộ ${age<60?`${age} giây`:`${Math.floor(age/60)} phút`} trước`} · {connected?'luồng trực tiếp':'đang kết nối lại luồng'}</span> : <span className="ui-stamp">{session.status==='ENDED'?'Số liệu đã chốt':'Đang chờ đến giờ họp để tính hiện diện'}</span>}
      {active && stats?.syncMessage && healthTone!=='ok' && <span className="ui-hint">{stats.syncMessage}</span>}
      {live && canOperate && <button type="button" className="ui-btn ui-btn-sm" disabled={scanning} onClick={()=>void scan()}><RefreshCw />{scanning?'Đang đồng bộ…':'Đồng bộ ngay'}</button>}
    </section>

    <MeetingKpis stats={stats} filter={filter} onFilter={setFilter} threshold={session.warningThresholdMinutes} />

    <div className="meeting-body">
      <div className="meeting-main">
        <Panel title={<>Đại biểu <span className="font-medium text-ink-500">· {filtered.length}/{registrations.length}</span></>} bodyClassName=""
          actions={<label className="meeting-search attendance-field"><span className="sr-only">Tìm đại biểu</span><Search aria-hidden="true" className="meeting-search-icon" /><input aria-label="Tìm đại biểu" type="search" placeholder="Tên, đơn vị, mã hoặc MAC" value={search} onChange={e=>setSearch(e.target.value)} /></label>}>
          {!filtered.length?<div className="attendance-empty"><strong>{registrations.length?'Không có đại biểu phù hợp':'Chưa có đại biểu đăng ký'}</strong>{registrations.length?'Đổi từ khóa hoặc bỏ lọc trạng thái.':'Đại biểu kết nối SSID buổi họp và gửi biểu mẫu trên portal.'}</div>:<div className="attendance-table-scroll"><table className="attendance-table ui-table-cards"><thead><tr><th>Đại biểu · Đơn vị</th><th>Trạng thái</th><th>AP · Tín hiệu</th><th style={{textAlign:'right'}}>Hiện diện</th><th><span className="sr-only">Thao tác</span></th></tr></thead><tbody>{filtered.map(reg=>{
            const absent=reg.absentStartedAt?effectiveDurationSeconds(reg.absentStartedAt,new Date(now),session.breaks,session.startTime,new Date(now)):0;
            const remaining=Math.max(0,session.warningThresholdMinutes*60-absent);
            const unit=String((departmentFieldId && reg.formAnswers?.[departmentFieldId]) || reg.formAnswers?.department || reg.identityValue);
            const apTitle=resolveApName(reg.currentApMac)
              || (preStartRemainingSecs>0 && live ? (singleRoomApName || 'Đã điểm danh sớm')
                : reg.status==='UNKNOWN' && healthTone!=='ok' ? (singleRoomApName || 'Đang chờ đồng bộ AP')
                : singleRoomApName || 'Chưa xác nhận AP');
            const signalLabel=reg.currentRssi!=null
              ? `${reg.currentRssi} dBm`
              : reg.currentApMac
                ? 'Đã xác nhận AP'
                : preStartRemainingSecs>0 && live
                  ? 'Đo tín hiệu khi vào giờ họp'
                  : reg.status==='UNKNOWN' && healthTone!=='ok'
                    ? 'Đang đối soát tín hiệu AP'
                    : singleRoomApName
                      ? (reg.status==='PRESENT'?'Đang đo tín hiệu…':'Mất tín hiệu từ AP')
                      : '—';
            return <tr key={reg.id}>
              <td data-label="Đại biểu"><strong style={{color:'var(--ink-900)'}}>{reg.displayName}</strong><div className="attendance-muted">{unit} · <span className="font-mono">{reg.primaryMac}</span></div></td>
              <td data-label="Trạng thái"><span className="ui-pill attendance-badge" data-tone={statusTone(reg.status)} data-status={reg.status}>{REGISTRATION_LABELS[reg.status]}</span>{preStartRemainingSecs>0 && reg.status==='PRESENT' && <div className="attendance-muted attendance-numbers">Tính giờ sau {clock(preStartRemainingSecs)}</div>}{reg.status==='TEMPORARY_ABSENT' && <div className="attendance-muted attendance-numbers" style={{color:'var(--warn-text)'}}>{currentBreak?'Tạm dừng (giải lao)':`Cảnh báo sau ${Math.floor(remaining/60)}:${String(remaining%60).padStart(2,'0')}`}</div>}</td>
              <td data-label="AP · Tín hiệu"><div>{apTitle}</div><div className="meeting-signal"><SignalBars rssi={reg.currentRssi} />{signalLabel}</div></td>
              <td data-label="Hiện diện" style={{textAlign:'right'}} className="attendance-numbers"><div className="font-mono" style={{color:'var(--ink-900)',fontWeight:500}} title={durationLabel(reg.totalPresentSeconds)}>{clock(reg.totalPresentSeconds)}</div><div className="attendance-muted font-mono">vắng {clock(reg.totalAbsentSeconds)}{reg.totalUnknownSeconds?` · chưa rõ ${clock(reg.totalUnknownSeconds)}`:''}</div></td>
              <td style={{textAlign:'right'}}><button type="button" className="ui-btn ui-btn-sm" aria-label={`Chi tiết ${reg.displayName}`} onClick={()=>{setSelectedId(reg.id);setEditing(false);}}>Chi tiết</button></td>
            </tr>;
          })}</tbody></table></div>}
        </Panel>
        <div className="ui-grid-auto" style={{['--min' as any]:'280px'}}>
          <details className="ui-panel meeting-collapsible"><summary>Khách mời <span>· {session.guestClients?.length || 0} thiết bị</span></summary><Hint>Không tính vào số đại biểu điểm danh.</Hint>{session.guestClients?.length?<div className="attendance-table-scroll"><table className="attendance-table ui-table-cards"><thead><tr><th>MAC</th><th>IP</th><th>AP</th><th>Kết nối</th></tr></thead><tbody>{session.guestClients.map(client=><tr key={client.id}><td data-label="MAC" className="font-mono">{client.mac}</td><td data-label="IP" className="font-mono">{client.ip || '—'}</td><td data-label="AP">{resolveApName(client.apMac) || '—'}</td><td data-label="Kết nối"><StatusPill tone={client.isConnected?'ok':'neutral'}>{client.isConnected?'Đang kết nối':'Chưa xác nhận'}</StatusPill></td></tr>)}</tbody></table></div>:<p className="ui-hint">Chưa có thiết bị khách mời.</p>}</details>
          <details className="ui-panel meeting-collapsible"><summary>Chưa hoàn tất điểm danh <span>· {session.unregisteredClients?.length || 0} thiết bị</span></summary><Hint>Đã vào WiFi phòng họp nhưng chưa gửi biểu mẫu.</Hint>{session.unregisteredClients?.length?<div className="attendance-table-scroll"><table className="attendance-table ui-table-cards"><thead><tr><th>MAC</th><th>IP</th><th>AP</th><th>Lần thấy cuối</th></tr></thead><tbody>{session.unregisteredClients.map(c=><tr key={c.id}><td data-label="MAC" className="font-mono">{c.mac}</td><td data-label="IP" className="font-mono">{c.ip || '—'}</td><td data-label="AP">{resolveApName(c.apMac) || '—'}</td><td data-label="Lần thấy cuối">{meetingDate(c.lastSeenAt)}</td></tr>)}</tbody></table></div>:<p className="ui-hint">Chưa ghi nhận thiết bị nào.</p>}</details>
        </div>
      </div>
      <aside className="meeting-rail">
        <Panel title="Đại biểu theo AP" description="Chỉ tính đại biểu đang hiện diện."><ApLoadList registrations={registrations} aps={session.targetAps} /></Panel>
        <Panel title="Diễn biến hiện diện" actions={<span className="ui-hint">Từ lúc mở trang</span>}><PresenceTrend values={trend} /></Panel>
        <Panel title="Cấu hình">
          <dl className="meeting-config">
            <dt>Mẫu điểm danh</dt><dd>{templateId?<><span>{session.templateName || 'Mẫu đang liên kết'}</span><div className="meeting-links"><Link target="_blank" rel="noopener noreferrer" href={`/admin/templates/${templateId}/preview?screen=attendance_gate`}>Xem trước<ExternalLink aria-hidden="true" /></Link>{canOperate && <Link target="_blank" rel="noopener noreferrer" href={`/admin/templates/${templateId}/builder?screen=attendance_gate`}>Thiết kế<ExternalLink aria-hidden="true" /></Link>}</div>{!session.templateReadiness?.attendanceReady && <p className="ui-hint" style={{color:'var(--warn-text)',marginTop:6}}>Cần bật màn điểm danh trong bản xuất bản.</p>}</>:<span className="attendance-muted">Chưa liên kết mẫu.</span>}</dd>
            <dt>SSID · Site</dt><dd>{session.ssid} · {session.unifiSite}</dd>
            <dt>Phạm vi AP</dt><dd>{session.targetApMacs.length?session.targetApMacs.map(mac=><div key={mac}>{resolveApName(mac) || mac}</div>):'Toàn bộ AP trên SSID'}</dd>
            <dt>Ngưỡng vắng</dt><dd>{session.warningThresholdMinutes} phút</dd>
            {session.breaks?.length?<><dt>Giải lao ({totalBreakMins} phút)</dt><dd>{session.breaks.map(b=><div key={b.id} className="attendance-muted">{meetingDate(b.startedAt)} – {meetingDate(b.endedAt)}</div>)}</dd></>:null}
          </dl>
        </Panel>
        <Panel title="Nhật ký">
          <ol className="meeting-log">{session.logs?.length?session.logs.map(log=><li key={log.id}><time dateTime={log.createdAt}>{new Date(log.createdAt).toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hour12:false})}</time><span>{log.message}</span></li>):<li><span />Chưa có sự kiện.</li>}</ol>
        </Panel>
      </aside>
    </div>

    <MeetingPresentation containerRef={presentRef} active={presentation.active} onExit={()=>void presentation.toggle()} name={session.name} location={session.location} ssid={session.ssid} stats={stats} registrations={registrations} aps={session.targetAps} clocks={clocks} wifi={session.manageRoomWifi?session.wifiStatus:{status:'active'}} now={now} />

    {action && <AttendanceDialog title={action==='start'?'Bắt đầu buổi họp':action==='break'?'Thiết lập giờ giải lao':'Kết thúc buổi họp'} onClose={closeAction} busy={busy}>
      {action==='start' && <div style={{display:'grid',gap:8}}><p>Bật WiFi phòng họp và bắt đầu giám sát điểm danh.</p><Hint details="Hệ thống kiểm tra mẫu đã xuất bản rồi giám sát thiết bị qua UniFi Controller. Khi bật WiFi phòng họp, máy đang dùng NXBST-2026 tại T11 sẽ ngắt và phải kết nối lại. Chờ trạng thái “WiFi phòng họp đã sẵn sàng” rồi mới mời đại biểu kết nối.">Máy đang dùng NXBST-2026 tại T11 sẽ phải kết nối lại.</Hint></div>}
      {action==='break' && <div style={{display:'grid',gap:12}}>
        <Hint details="Khoảng giải lao được trừ khỏi tổng thời gian hiện diện. Hết giờ, hệ thống tự tiếp tục tính giờ.">Tạm dừng tính giờ; tự tiếp tục khi hết giờ.</Hint>
        {currentBreak && <Banner tone="warn" action={<button type="button" className="ui-btn ui-btn-sm" disabled={busy} onClick={()=>void transition({endBreakNow:true})}>Kết thúc giải lao ngay</button>}>Đang giải lao, còn {clock(breakRemainingSecs)}.</Banner>}
        <label className="attendance-field">Thời gian giải lao (phút)
          <input type="number" aria-label="Thời gian nghỉ giải lao (phút)" min={1} max={240} required value={breakMinutes} onChange={e=>setBreakMinutes(Math.max(1,Number(e.target.value)||1))} />
        </label>
        <div className="attendance-actions" style={{justifyContent:'flex-start'}}>
          {[10,15,20,30].map(preset=><button key={preset} type="button" onClick={()=>setBreakMinutes(preset)} className={breakMinutes===preset?'attendance-primary':''}>{preset} phút</button>)}
        </div>
      </div>}
      {action==='end' && session.status==='READY' && <p>Kết thúc ngay và khôi phục WiFi thường ngày. Dữ liệu đã đăng ký được giữ lại. <strong>Không thể hoàn tác.</strong></p>}
      {action==='end' && session.status!=='READY' && <div style={{display:'grid',gap:12}}>
        <Hint details={`Nếu bấm kết thúc muộn hơn thực tế (ví dụ họp xong lúc 12:00 nhưng tối mới bấm), hãy chọn đúng 12:00. Thời gian điểm danh chỉ tính từ ${meetingDate(session.startTime)} tới mốc đã chọn.`}>Chọn giờ kết thúc thực tế của buổi họp.</Hint>
        <label className="attendance-field">Thời gian kết thúc phiên họp
          <input type="datetime-local" aria-label="Thời gian kết thúc phiên họp" required value={endTimeInput} onChange={e=>setEndTimeInput(e.target.value)} />
        </label>
      </div>}
      <footer><button disabled={busy} onClick={closeAction}>Hủy</button><button disabled={busy} className="attendance-primary" onClick={()=>void transition()}>{busy?'Đang xử lý…':'Xác nhận'}</button></footer>
    </AttendanceDialog>}
    {selected && <AttendanceDialog title={`Hồ sơ: ${selected.displayName}`} onClose={closeDetails} busy={busy}>
      <StatusPill tone={statusTone(selected.status)}>{REGISTRATION_LABELS[selected.status]}</StatusPill>
      <dl className="attendance-detail-grid" style={{padding:'16px 0'}}><div><dt>Mã định danh</dt><dd>{selected.identityValue}</dd></div><div><dt>Thiết bị</dt><dd className="font-mono">{selected.primaryMac}</dd></div><div><dt>Đăng ký / Lần thấy đầu</dt><dd>{meetingDate(selected.firstSeenAt)}</dd></div><div><dt>Lần xác nhận gần nhất</dt><dd>{meetingDate(selected.lastSeenAt)}</dd></div>{Object.entries(selected.formAnswers || {}).map(([key,value])=><div key={key}><dt>{session.formSchema?.find(field=>field.id===key)?.label || key}</dt><dd>{String(value)}</dd></div>)}</dl>
      {editing?<form onSubmit={e=>{e.preventDefault();void saveAttendee();}} style={{display:'grid',gap:12}}>{editError && <div role="alert" className="attendance-error">{editError}</div>}<label className="attendance-field">Họ và tên<input aria-label="Họ và tên đại biểu" required value={editName} onChange={e=>setEditName(e.target.value)} /></label><label className="attendance-field">MAC thiết bị<input aria-label="MAC thiết bị đại biểu" required disabled={session.status==='ENDED'} value={editMac} onChange={e=>setEditMac(e.target.value)} /></label>{editMac.trim().toLowerCase()!==selected.primaryMac.toLowerCase() && <label className="attendance-field">Lý do đổi thiết bị<input required value={reason} onChange={e=>setReason(e.target.value)} /></label>}<div className="attendance-actions"><button disabled={busy} className="attendance-primary" type="submit">{busy?'Đang lưu…':'Lưu thông tin'}</button><button disabled={busy} type="button" onClick={()=>setEditing(false)}>Hủy sửa</button></div></form>:canOperate && <button onClick={()=>{setEditing(true);setEditName(selected.displayName);setEditMac(selected.primaryMac);setReason('');setEditError('');}}><Pencil />Sửa thông tin / thiết bị</button>}
      <h3 style={{fontSize:16,marginTop:24}}>Lịch sử hiện diện</h3><ol className="attendance-activity" style={{padding:0,maxHeight:220}}>{selected.intervals?.length?selected.intervals.map(interval=><li key={interval.id}><strong>{interval.status==='PRESENT'?'Hiện diện':interval.status==='UNKNOWN'?'Chưa xác định':'Mất kết nối'}</strong><div>{meetingDate(interval.joinedAt)} – {interval.leftAt?meetingDate(interval.leftAt):'Đang tiếp diễn'}</div></li>):<li>Chưa có khoảng theo dõi.</li>}</ol><footer><button onClick={closeDetails} disabled={busy}><X />Đóng</button></footer>
    </AttendanceDialog>}
  </div>;
}
