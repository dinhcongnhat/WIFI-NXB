import {NextRequest,NextResponse} from 'next/server';
import {backendDestination} from '@/lib/backend-proxy';
export function middleware(req:NextRequest){
 try{
  const forwarded=req.headers.get('x-forwarded-host')?.split(',')[0].trim();
  const host=(forwarded||req.headers.get('host')||req.nextUrl.host).toLowerCase().replace(/:\d+$/,'');
  if(host==='solutionai.com.vn'||host==='www.solutionai.com.vn'){
   const primary=new URL('https://wifi.nxbctqg.net');
   primary.pathname=req.nextUrl.pathname;primary.search=req.nextUrl.search;
   return NextResponse.redirect(primary,308);
  }
  const destination=backendDestination(req.url,process.env.APP_SERVER_MODE,process.env.BACKEND_URL);
  return destination?NextResponse.rewrite(new URL(destination)):NextResponse.next();
 }catch{return NextResponse.json({success:false,error:'Chưa cấu hình kết nối backend hợp lệ.'},{status:503});}
}
export const config={matcher:['/:path*']};
