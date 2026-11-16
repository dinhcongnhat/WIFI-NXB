'use client';

import {useEffect,useState} from 'react';
import {portalProgressMark,portalProgressStyles} from '@/lib/portal-progress';

/** Indeterminate: only a confirmed server result can claim authorization. */
export default function PortalProgress({phase='loading',message}:{phase?:'loading'|'connecting';message?:string}) {
 const [slow,setSlow]=useState(false);
 useEffect(()=>{setSlow(false);const timer=setTimeout(()=>setSlow(true),8000);return()=>clearTimeout(timer);},[phase]);
 const title=phase==='connecting'?'Đang xác thực kết nối WiFi':'Đang tải trang kết nối WiFi';
 const detail=message||(phase==='connecting'?(slow?'Điểm phát đang xử lý. Hãy giữ kết nối WiFi; trang sẽ tự chuyển khi có Internet.':'Đang gửi yêu cầu tới điểm phát. Xác thực xong sẽ chuyển tới trang đích.'):(slow?'Trang kết nối đang tải lâu hơn dự kiến. Hệ thống đang kiểm tra lại…':'Đang chuẩn bị nội dung dành cho bạn…'));
 return <div className="nxb-progress" data-portal-progress={phase}>
  <style>{portalProgressStyles}</style>
  <div className="nxb-progress__content">
   <p className="nxb-progress__eyebrow">WiFi Marketing</p>
   <div className="nxb-progress__mark" dangerouslySetInnerHTML={{__html:portalProgressMark}} />
   <h1>{title}</h1>
   <p className="nxb-progress__message" role="status" aria-live="polite">{detail}</p>
   <div className="nxb-progress__track" role="progressbar" aria-label={title} aria-valuetext={detail}><span className="nxb-progress__bar" style={{width:'45%'}} /></div>
   <div className="nxb-progress__steps" aria-hidden="true"><span className="active">01 · Tải giao diện</span><span className={phase==='connecting'?'active':''}>02 · Kết nối</span><span>03 · Chuyển hướng</span></div>
   <p className="nxb-progress__brand">Powered by <strong>NXBCTQGST</strong></p>
   {phase==='connecting'&&slow&&<a className="nxb-progress__help" href={typeof window==='undefined'?'/portal':window.location.href}>Mở lại trang kết nối nếu cần</a>}
  </div>
 </div>;
}
