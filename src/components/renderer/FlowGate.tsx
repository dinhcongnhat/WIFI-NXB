'use client';
import {portalImageProps,portalImageSource} from '@/lib/portal-images';
import React, { useEffect, useRef, useState } from 'react';
import type { AnnouncementElement, AttendanceGateElement, PortalParams, VideoGateElement } from '@/types';
import type { FormFieldDefinition } from '@/types/attendance';
import type { GateScreenId, RenderMode } from '@/lib/template-document';
import { getDialogMaxWidth, getDialogThemeStyles } from './PortalRenderer';
import { gateAction, MOCK_ATTENDANCE_SESSION, type AttendanceContext, type SimulationOutcome } from './flow-runtime';

type GateElement = VideoGateElement | AttendanceGateElement | AnnouncementElement;
export default function FlowGate({element,screen,mode,params,portalSessionId,attendanceContext,isDesktop,outcome,onDone,onResult,autoHeight=false}: {
  element:GateElement;screen:GateScreenId;mode:RenderMode;params:Partial<PortalParams>;portalSessionId?:string;
  attendanceContext?:AttendanceContext;isDesktop:boolean;autoHeight?:boolean;outcome:SimulationOutcome;onDone:(reason?:'guest')=>void;onResult:(message:string)=>void;
}) {
  const wait = element.type === 'attendance_gate' ? 0 : Math.max(0,element.skipAfter ?? 5);
  const [seconds,setSeconds] = useState(wait);
  const [answers,setAnswers] = useState<Record<string,unknown>>({});
  const [error,setError] = useState(''); const [pending,setPending] = useState(false);
  const [muted,setMuted] = useState(element.type === 'video_gate' ? element.muted ?? true : true);
  const videoRef=useRef<HTMLVideoElement>(null);
  const [playbackBlocked,setPlaybackBlocked]=useState(false);
  const [videoProgress,setVideoProgress]=useState(0);
  const [videoWaiting,setVideoWaiting]=useState(true);
  useEffect(()=>{
    const video=videoRef.current;
    if(mode==='edit'||element.type!=='video_gate'||!element.videoUrl||!video)return;
    void video.play().catch(()=>setPlaybackBlocked(true));
  },[mode,element.type,element.type==='video_gate'?element.videoUrl:undefined]);
  function playVideoWithSound(){
    const video=videoRef.current;if(!video||mode==='edit')return;
    // These DOM operations must run synchronously inside the tap, before React effects.
    video.muted=false;video.volume=1;setMuted(false);setPlaybackBlocked(false);setError('');
    void video.play().catch(()=>{setPlaybackBlocked(true);setError('Chưa phát được video. Hãy chạm Phát video để thử lại.');});
  }

  const session = attendanceContext?.session || (mode !== 'live' ? MOCK_ATTENDANCE_SESSION : undefined);
  const theme = getDialogThemeStyles(element.dialogTheme);
  const fields:FormFieldDefinition[] = session?.formSchema?.length ? session.formSchema : MOCK_ATTENDANCE_SESSION.formSchema;
  const [nowMs,setNowMs] = useState(()=>Date.now());
  useEffect(() => {
    if (mode === 'edit' || element.type !== 'attendance_gate') return;
    const startMs = session?.startTime ? Date.parse(session.startTime) : NaN;
    if (!Number.isFinite(startMs) || startMs <= Date.now()) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [mode, element.type, session?.startTime]);
  const sessionStartMs = session?.startTime ? Date.parse(session.startTime) : NaN;
  const preStartRemainingSeconds = element.type === 'attendance_gate' && Number.isFinite(sessionStartMs) && sessionStartMs > nowMs
    ? Math.max(0, Math.ceil((sessionStartMs - nowMs) / 1000))
    : 0;
  const formatPreStartCountdown = (secs:number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return h > 0 ? `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}` : `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  };
  useEffect(() => {
    setAnswers(Object.fromEntries(fields.filter(field=>field.defaultValue!==undefined).map(field=>[field.id,field.defaultValue])));
  }, [session?.id]);
  useEffect(() => {
    if (mode === 'edit' || seconds <= 0) return;
    const timer = setTimeout(()=>setSeconds(n=>n-1),1000);return()=>clearTimeout(timer);
  },[mode,seconds]);
  async function complete(event?:React.FormEvent) {
    event?.preventDefault(); if (mode === 'edit' || seconds > 0 || pending) return;
    setError('');
    if (screen === 'attendance_gate') {
      const missing = fields.find(f => f.required && (answers[f.id] === undefined || answers[f.id] === false || String(answers[f.id]).trim() === '' || (Array.isArray(answers[f.id]) && (answers[f.id] as unknown[]).length === 0)));
      if (missing) {setError(`Vui lòng điền ${missing.label}`);return;}
    }
    if (mode === 'simulate' && outcome !== 'success') {
      const message = outcome === 'error' ? 'Không thể hoàn tất. Hãy thử lại (mô phỏng).' : 'Đang chờ xử lý (mô phỏng)…';
      setError(message);onResult(message);return;
    }
    setPending(true);
    try {await gateAction({screen,mode,params,portalSessionId,session,answers});onDone();}
    catch (cause) {setError(cause instanceof Error ? cause.message : 'Lỗi kết nối máy chủ. Vui lòng thử lại.');}
    finally {setPending(false);}
  }
  async function continueAsGuest() {
    if(mode==='edit'||pending)return;
    setError('');setPending(true);
    try {await gateAction({screen,mode,params,portalSessionId,session,skipAttendance:true});onDone('guest');}
    catch(cause){setError(cause instanceof Error?cause.message:'Không thể tiếp tục. Vui lòng thử lại.');}
    finally{setPending(false);}
  }
  function input(field:FormFieldDefinition) {
    const value = answers[field.id] ?? field.defaultValue ?? '';
    const update = (value:unknown) => setAnswers(previous=>({...previous,[field.id]:value}));
    const common = {id:`gate-${field.id}`,name:field.id,required:field.required,disabled:mode==='edit',style:{boxSizing:'border-box' as const,width:'100%',minHeight:48,padding:12,border:'1px solid #cbd5e1',fontFamily:'inherit',fontSize:16,borderRadius:8,color:'#0f172a',background:'#fff'},'aria-label':field.label};
    if (field.type === 'select') return <select {...common} value={String(value)} onChange={e=>update(e.target.value)}><option value="">Chọn…</option>{field.options?.map(option=><option key={option}>{option}</option>)}</select>;
    if (field.type === 'textarea') return <textarea {...common} placeholder={field.placeholder} maxLength={field.maxLength} value={String(value)} onChange={e=>update(e.target.value)} />;
    if (field.type === 'checkbox' && !field.options?.length) return <input {...common} type="checkbox" style={{width:20,height:20}} checked={!!value} onChange={e=>update(e.target.checked)} />;
    if (field.type === 'radio' || field.type === 'checkbox') return <div>{field.options?.map(option=><label key={option} style={{display:'block',padding:4}}><input type={field.type} name={field.id} disabled={mode==='edit'} checked={field.type==='radio' ? value===option : Array.isArray(value) && value.includes(option)} onChange={e=>update(field.type==='radio' ? option : e.target.checked ? [...(Array.isArray(value)?value:[]),option] : (Array.isArray(value)?value:[]).filter(item=>item!==option))} /> {option}</label>)}</div>;
    return <input {...common} type={field.type === 'phone' ? 'tel' : field.type} placeholder={field.placeholder} maxLength={field.maxLength} value={String(value)} onChange={e=>update(e.target.value)} />;
  }
  const buttonStyle:React.CSSProperties = {minHeight:48,padding:'12px 18px',fontSize:15,fontFamily:'inherit',fontWeight:600,lineHeight:1.5,width:'100%',background:element.buttonBgColor || '#23556a',color:element.buttonTextColor || '#fff',border:0,borderRadius:10,cursor:mode==='edit'||seconds>0||pending?'default':'pointer',opacity:mode==='edit'||seconds>0||pending ? .65 : 1};
  return <div className="portal-flow" data-flow-content={screen} style={{fontFamily:"'Be Vietnam Pro', sans-serif",lineHeight:1.65,width:'100%',height:autoHeight?'auto':'100%',overflow:autoHeight?'visible':'auto',display:'flex',justifyContent:'center',alignItems:'start'}}>
    <div style={{width:'100%',maxWidth:getDialogMaxWidth(element.dialogSize,element.dialogMaxWidthDesktop,element.dialogMaxWidth,isDesktop),background:element.type==='announcement'?element.bgColor:theme.cardBg,border:theme.cardBorder,borderRadius:element.borderRadius||'20px',padding:isDesktop?28:18,boxSizing:'border-box',color:theme.messageColor}}>
      <h2 style={{margin:'0 0 8px',color:element.type==='announcement'?element.titleColor||theme.titleColor:theme.titleColor,lineHeight:1.4,fontSize:element.type==='announcement'?element.titleFontSize||'23px':'23px',fontWeight:element.type==='announcement'?(element.titleBold?700:600):700,fontStyle:element.type==='announcement'&&element.titleItalic?'italic':undefined}}>{element.type==='announcement'?element.title:element.dialogTitle || session?.dialogTitle}</h2>
      <p style={{margin:'0 0 14px',color:element.type==='announcement'?element.messageColor:undefined,fontSize:element.type==='announcement'?element.messageFontSize||'15px':'15px',fontWeight:element.type==='announcement'&&element.messageBold?700:undefined,fontStyle:element.type==='announcement'&&element.messageItalic?'italic':undefined}}>{element.type==='announcement'?element.message:element.dialogMessage || session?.dialogDescription}</p>
      {preStartRemainingSeconds > 0 && <div role="status" style={{margin:'0 0 14px',padding:'10px 12px',borderRadius:10,background:theme.isDark?'rgba(245,158,11,0.16)':'#fffbeb',border:theme.isDark?'1px solid rgba(245,158,11,0.4)':'1px solid #fde68a',color:theme.isDark?'#fde68a':'#92400e',fontSize:13,lineHeight:1.5}}>
        <strong>Điểm danh sớm trước giờ họp:</strong> Bạn có thể điền tên điểm danh ngay bây giờ. Hệ thống sẽ đếm ngược <strong>{formatPreStartCountdown(preStartRemainingSeconds)}</strong> và chính thức tính giờ từ <strong>{new Date(sessionStartMs).toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit'})}</strong> mà không cần điểm danh lại.
      </div>}
      {element.type==='video_gate' && <>
        <div style={{margin:'0 auto 12px',width:element.aspectRatio==='9:16'?'min(100%, 240px, 30.9375vh)':isDesktop?element.frameWidthDesktop||element.frameWidth:element.frameWidth,maxWidth:'100%',aspectRatio:element.aspectRatio==='9:16'?'9/16':element.aspectRatio==='4:3'?'4/3':'16/9',maxHeight:'min(440px, 55vh)',background:'#000',borderRadius:12,overflow:'hidden'}}>
          {element.videoUrl?<video ref={videoRef} src={element.videoUrl} poster={element.poster?portalImageSource(element.poster,isDesktop):undefined} autoPlay={mode!=='edit'} muted={muted} playsInline controls={mode!=='edit'} preload="auto" onPlaying={()=>{setPlaybackBlocked(false);setVideoWaiting(false);}} onWaiting={()=>setVideoWaiting(true)} onTimeUpdate={event=>{const v=event.currentTarget;if(Number.isFinite(v.duration)&&v.duration>0)setVideoProgress(Math.min(100,Math.floor(v.currentTime/v.duration*100)));}} onVolumeChange={event=>setMuted(event.currentTarget.muted)} onError={()=>{setVideoWaiting(false);setPlaybackBlocked(true);setError('Không tải được video. Hãy kiểm tra kết nối WiFi rồi thử phát lại.');}} style={{width:'100%',height:'100%',objectFit:'contain'}} />:<div style={{padding:20,color:'#fff'}}>Chưa có video</div>}
        </div>
        {element.videoUrl && mode!=='edit' && <div style={{marginBottom:14}}>
          <div style={{display:'flex',justifyContent:'space-between',gap:12,fontSize:12,marginBottom:6,opacity:.8}}><span>{videoWaiting?'Đang tải video…':'Tiến trình xem video'}</span><span>{videoProgress}%</span></div>
          <progress aria-label="Tiến trình xem video" value={videoProgress} max={100} style={{width:'100%',height:5,accentColor:element.buttonBgColor||'#b91c1c'}} />
        </div>}
        {(mode!=='edit'||element.showVolumeControl!==false) && <button type="button" disabled={mode==='edit'} aria-pressed={!muted} onClick={()=>{if(muted||playbackBlocked)playVideoWithSound();else{if(videoRef.current)videoRef.current.muted=true;setMuted(true);}}} style={{touchAction:'manipulation',minHeight:48,width:'100%',padding:'10px 16px',marginBottom:12,border:'1px solid currentColor',borderRadius:10,fontSize:15,fontWeight:600,background:'transparent',color:'inherit'}}>{playbackBlocked?'Chạm để phát video có tiếng':muted?'Bật âm thanh video':'Tắt âm thanh video'}</button>}

      </>}
      {element.type==='announcement' && <>
        {element.imageUrl && <img {...portalImageProps(element.imageUrl,isDesktop)} alt={element.title} style={{width:'100%',maxHeight:300,objectFit:'contain',marginBottom:12}} />}
        {element.videoUrl && <video src={element.videoUrl} autoPlay={mode!=='edit'&&element.autoPlayVideo!==false} muted playsInline controls={mode!=='edit'} style={{width:'100%',maxHeight:300,objectFit:'contain'}} />}
      </>}
      {error && <p role="alert" style={{padding:12,borderRadius:8,background:'#fff1f2',color:'#9f1239'}}>{error}</p>}
      {element.type==='attendance_gate'?<form onSubmit={complete}>
        {fields.map(field=><div key={field.id} style={{marginBottom:18,textAlign:'left',fontSize:14,fontWeight:500}}><label htmlFor={`gate-${field.id}`} style={{display:'block',marginBottom:5}}>{field.label}{field.required?' *':''}</label>{input(field)}</div>)}
        <button type="submit" disabled={mode==='edit'||pending} style={buttonStyle}>{pending?'Đang xử lý…':element.buttonText||session?.confirmButtonText}</button>
        <button type="button" disabled={mode==='edit'||pending} onClick={()=>void continueAsGuest()} style={{...buttonStyle,marginTop:10,background:'transparent',color:theme.messageColor,border:'1px solid currentColor'}}>Tiếp tục với tư cách khách mời</button>
      </form>:<button type="button" disabled={mode==='edit'||seconds>0||pending} style={buttonStyle} onClick={()=>void complete()}>{pending?'Đang xử lý…':seconds>0?`Đợi ${seconds}s để tiếp tục`:element.type==='announcement'?element.buttonText:'Tiếp tục kết nối WiFi'}</button>}
    </div>
  </div>;
}
