import {NextRequest,NextResponse} from 'next/server';
import {wifiConnectionSuccess} from './portal-success';
import {portalConnectionFailure,portalConnectionPending} from './portal-connection-pending';
export function portalGrantResponse(req:NextRequest,row:any):Response{
 if(row.state==='ready'&&row.redirectUrl){
  const response=wifiConnectionSuccess(row.redirectUrl,req);
  response.headers.set('X-Portal-Status-Url','/api/connect/status?attemptId='+encodeURIComponent(row.id));
  return response;
 }
 if(['denied','expired'].includes(row.state))return portalConnectionFailure(req,409,'Phiên WiFi đã thay đổi. Hãy mở lại trang WiFi và kết nối lại.');
 const incoming=new URL(req.url);incoming.searchParams.set('attemptId',row.id);
 const statusParams=new URLSearchParams(incoming.search);statusParams.delete('portalSessionId');statusParams.delete('sessionId');
 const statusUrl='/api/connect/status?'+statusParams;
 const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','Retry-After':'1','X-Portal-Poll-After-Ms':'250'};
 if(req.method==='POST'||req.headers.get('accept')?.includes('application/json'))return NextResponse.json({success:false,code:'PORTAL_GRANT_PENDING',attemptId:row.id,statusUrl,state:row.state},{status:202,headers});
 // The legacy no-JS adapter refreshes the read-only attempt, not another grant.
 return portalConnectionPending(new NextRequest(incoming,{headers:req.headers}));
}
