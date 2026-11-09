/** Probe only the trusted server-configured origin; guest redirect URLs are never fetched. */
export async function assertPortalOriginReady():Promise<void>{
 const raw=process.env.NEXT_PUBLIC_APP_URL;
 if(!raw)throw Error('Chưa cấu hình địa chỉ HTTPS của Portal website');
 let origin:URL;
 try{origin=new URL(raw);}catch{throw Error('Địa chỉ HTTPS của Portal website không hợp lệ');}
 if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash)throw Error('Địa chỉ HTTPS của Portal website không hợp lệ');
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),5000);timer.unref?.();
 try{
  const response=await fetch(new URL('/api/monitor/health',origin).toString(),{method:'GET',redirect:'error',cache:'no-store',signal:controller.signal,headers:{Accept:'application/json'}});
  if(response.status!==200)throw Error('Portal HTTPS health unavailable');
  const health=await response.json();
  if(health?.status!=='ok'||health?.mode!=='backend')throw Error('Portal HTTPS health mismatch');
 }catch{
  throw Error('Portal website chưa phản hồi HTTPS đúng dịch vụ. Hãy kiểm tra DNS, chứng chỉ HTTPS và kết nối đến máy chủ Portal rồi thử lại.');
 }finally{clearTimeout(timer);}
}
