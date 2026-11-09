import {NextRequest,NextResponse} from 'next/server';
import {portalProgressStyles,portalProgressMark,portalProgressBrand,portalProgressPercent} from '@/lib/portal-progress';
import {readPortalSessionId} from '@/lib/attendance/runtime';
import type {GuestContext} from './campaign-hotspot-policy';
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function refreshedPortalUrl(token:unknown):string|null{
 const s=readPortalSessionId(token);if(!s?.unifiSite)return null;
 const q=new URLSearchParams({mac:s.mac,ssid:s.ssid,apMac:s.apMac,unifiSite:s.unifiSite});return '/portal?'+q;
}
export function changedPortalResponse(req:NextRequest,context:GuestContext):NextResponse{
 const portalUrl='/portal?'+new URLSearchParams({mac:context.mac,ssid:context.ssid,apMac:context.apMac,unifiSite:context.unifiSite});
 const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer'};
 if(req.method==='POST'||req.headers.get('accept')?.includes('application/json'))return NextResponse.json({success:false,code:'PORTAL_SESSION_REFRESH',portalUrl,error:'Điểm phát đã thay đổi yêu cầu xác thực. Hãy mở lại trang WiFi.'},{status:409,headers});
 return new NextResponse(null,{status:303,headers:{...headers,Location:portalUrl}});
}
/** Only reached after an explicit connect request, never from loading the portal. */
export function portalConnectionPending(req:NextRequest):NextResponse{
 const incoming=new URL(req.url);const raw=Number(incoming.searchParams.get('_wifiRetry')||0);const attempt=Number.isInteger(raw)&&raw>=0?raw:20;const started=Number(incoming.searchParams.get('_wifiStarted')||Date.now());const startedAt=Number.isFinite(started)&&started>0&&started<=Date.now()?started:Date.now();const again=attempt<20&&Date.now()-startedAt<45000;
 incoming.searchParams.set('_wifiRetry',String(attempt+1));incoming.searchParams.set('_wifiStarted',String(startedAt));const next=escape(incoming.pathname+incoming.search);const portal=escape(refreshedPortalUrl(incoming.searchParams.get('portalSessionId'))||'/portal');
 if(req.headers.get('accept')?.includes('application/json'))return NextResponse.json({success:false,code:again?'UNIFI_AUTHORIZATION_PENDING':'UNIFI_AUTHORIZATION_TIMEOUT',error:again?'Đang chờ điểm phát xác nhận kết nối.':'Chưa thể xác nhận Internet. Hãy mở lại trang WiFi và thử lại.',portalUrl:refreshedPortalUrl(incoming.searchParams.get('portalSessionId'))||'/portal'},{status:again?202:408,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Retry-After':'2'}});
 const percent=Math.max(60,portalProgressPercent(Date.now()-startedAt,'connecting'));
 const title=again?'Đang xác thực kết nối WiFi':'Chưa xác minh được thiết bị';
 const message=again?'Đang mở quyền truy cập Internet. Đang chờ điểm phát xác nhận; trang sẽ tự chuyển khi kết nối sẵn sàng.':'Hãy giữ kết nối với WiFi này và mở lại trang kết nối.';
 const html=`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${again?`<meta http-equiv="refresh" content="2;url=${next}">`:''}<title>Kết nối WiFi</title><style>body{margin:0}${portalProgressStyles}</style></head><body><main class="nxb-progress"><div class="nxb-progress__content"><p class="nxb-progress__eyebrow">WiFi Marketing</p><div class="nxb-progress__mark">${portalProgressMark}</div><h1>${title}</h1><p class="nxb-progress__message" role="status">${message}</p>${again?`<div class="nxb-progress__numbers"><span>Tiến trình ước tính</span><span class="nxb-progress__percent" aria-hidden="true">${percent}%</span></div><div class="nxb-progress__track" role="progressbar" aria-label="${title}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" aria-valuetext="Ước tính ${percent}%. ${message}"><span class="nxb-progress__bar" style="width:${percent}%"></span></div>`:''}<p class="nxb-progress__brand">${portalProgressBrand}</p><a class="nxb-progress__help" href="${portal}">Mở lại trang kết nối</a></div></main></body></html>`;
 return new NextResponse(html,{status:again?202:408,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Retry-After':'2','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"}});
}

/** Captive browsers need a readable recovery screen rather than raw server JSON or a portal loop. */
export function portalConnectionFailure(req:NextRequest,status=503,message?:string):NextResponse{
 const incoming=new URL(req.url);incoming.searchParams.delete('_wifiRetry');incoming.searchParams.delete('_wifiStarted');
 if(req.headers.get('accept')?.includes('application/json'))return NextResponse.json({success:false,error:message||'Điểm phát chưa xác nhận quyền Internet. Hãy giữ kết nối WiFi và thử lại.',portalUrl:refreshedPortalUrl(incoming.searchParams.get('portalSessionId'))||'/portal'},{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
 const retry=escape(incoming.pathname+incoming.search),portal=escape(refreshedPortalUrl(incoming.searchParams.get('portalSessionId'))||'/portal');
 return new NextResponse(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kết nối WiFi</title></head><body style="font:17px system-ui;padding:28px;max-width:440px;margin:15vh auto"><h1>Chưa hoàn tất kết nối WiFi</h1><p>${escape(message||'Điểm phát chưa xác nhận quyền Internet. Hãy giữ kết nối WiFi và thử lại.')}</p><p><a href="${retry}">Thử lại kết nối</a></p><p><a href="${portal}">Mở lại trang WiFi</a></p></body></html>`,{status,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"}});
}
