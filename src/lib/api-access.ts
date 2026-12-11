import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canAccessFeature, effectivePermissions, hasPermission, isAdminRole, requiresAdminAction, type AdminRole, type FeaturePermissions, type Permission } from '@/lib/permissions';
import { redactSecrets } from '@/lib/network/secrets';
import { requestToken, tokenRevoked } from '@/lib/admin-session';
import { consumeRequestBudget, requestRateLimitEnabled } from '@/lib/request-rate-limit';
export interface AdminIdentity { id: string; username: string; role: AdminRole; permissions: FeaturePermissions }
export class AccessError extends Error { constructor(public status: number, message: string) { super(message); this.name='AccessError'; } }
export async function getIdentity(req: NextRequest): Promise<AdminIdentity> {
  const payload=authenticateRequest(req);
  if(!payload || typeof payload.id!=='string')throw new AccessError(401,'Vui lòng đăng nhập để tiếp tục.');
  const account=await prisma.admin.findUnique({where:{id:payload.id},select:{id:true,username:true,role:true,permissions:true,disabled:true,mfaEnabled:true,mfaGeneration:true,tokenVersion:true}});
  if(!account || account.disabled || !isAdminRole(account.role))throw new AccessError(401,'Tài khoản không còn hiệu lực. Vui lòng đăng nhập lại.');
  // Tokens minted before tokenVersion existed carry no `tv` and count as version 1.
  if((typeof payload.tv==='number'?payload.tv:1)!==(account.tokenVersion??1))throw new AccessError(401,'Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại.');
  const token=requestToken(req);
  if(token&&await tokenRevoked(token))throw new AccessError(401,'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.');
  if((account.mfaEnabled&&!account.mfaGeneration)||(account.mfaGeneration&&payload.mfaGeneration!==account.mfaGeneration))throw new AccessError(401,'Vui lòng xác thực hai bước để tiếp tục.');
  return {id:account.id,username:account.username,role:account.role,permissions:effectivePermissions(account.role,account.permissions)};
}
export function errorResponse(error: unknown): NextResponse {
  if(error instanceof AccessError)return NextResponse.json({success:false,error:error.message},{status:error.status});
  console.error('[admin-api]',redactSecrets(error instanceof Error?error.message:String(error)));
  return NextResponse.json({success:false,error:'Không thể xử lý yêu cầu. Kiểm tra kết nối và nhật ký hệ thống.'},{status:500});
}
function checkWriteOrigin(req: NextRequest) {
  if(['GET','HEAD','OPTIONS'].includes(req.method))return;
  const origin=req.headers.get('origin');
  if(req.headers.get('sec-fetch-site')==='cross-site')throw new AccessError(403,'Nguồn yêu cầu không được phép.');
  // A verified, explicitly sent bearer token is not ambient cookie authority.
  // Frontend rewrites change req.url to the backend address on LAN deployments.
  if(req.headers.get('authorization')?.startsWith('Bearer '))return;
  const allowed=new Set([new URL(req.url).origin]);
  for(const value of [process.env.NEXT_PUBLIC_APP_URL,process.env.NEXT_PUBLIC_API_URL]){try{if(value)allowed.add(new URL(value).origin);}catch{}}
  if(!origin){
    // Cookie-authenticated browser mutations must carry a matching Origin (or same-origin Referer) (F-09).
    if(req.cookies.get('token')?.value){
      const referer=req.headers.get('referer');
      let refOrigin='';
      try{if(referer)refOrigin=new URL(referer).origin;}catch{}
      if(!refOrigin||!allowed.has(refOrigin))throw new AccessError(403,'Nguồn yêu cầu không được phép.');
    }
    return;
  }
  if(!allowed.has(origin))throw new AccessError(403,'Nguồn yêu cầu không được phép.');
}
/** Only these method/path pairs may carry a non-JSON body; their handlers never call req.json(). */
const RAW_BODY_ROUTES: { method: string; path: RegExp; type: RegExp }[] = [
  { method: 'POST', path: /^\/api\/upload$/, type: /^multipart\/form-data\s*;/i },
  { method: 'PUT', path: /^\/api\/media\/uploads\/[^/]+\/parts\/\d+$/, type: /^application\/octet-stream\s*(?:;|$)/i },
];
function rawBodyAllowed(method: string, pathname: string, contentType: string): boolean {
  return RAW_BODY_ROUTES.some(route => route.method === method && route.path.test(pathname) && route.type.test(contentType));
}
export function withPermission(level: Permission, handler: (req: NextRequest) => Promise<Response> | Response): (req: NextRequest, context?: any) => Promise<Response>;
export function withPermission<C>(level: Permission, handler: (req: NextRequest, context: C) => Promise<Response> | Response): (req: NextRequest, context: C) => Promise<Response>;
export function withPermission<C = any>(level: Permission, handler: (req: NextRequest, context: C) => Promise<Response> | Response) {
  return async function protectedHandler(req: NextRequest, context?: C): Promise<Response> {
    const started=Date.now();
    let response:Response;
    try {
      const user=await getIdentity(req); checkWriteOrigin(req);
      if(requestRateLimitEnabled()){
        const budget=await consumeRequestBudget('admin',user.id);
        if(!budget.allowed)throw new AccessError(429,`Bạn thao tác quá nhanh. Vui lòng thử lại sau ${budget.retryAfter} giây.`);
      }
      let required=level;
      const pathname=new URL(req.url).pathname;
      if(!['GET','HEAD','OPTIONS'].includes(req.method)){
        // Handlers call req.json() whatever the Content-Type says, so every body that is not
        // an explicitly allowed binary/multipart upload is inspected as JSON or refused.
        const contentType=req.headers.get('content-type')||'';
        if(!rawBodyAllowed(req.method,pathname,contentType)){
          if(contentType&&!/^(?:application\/json|application\/[a-z0-9.+-]+\+json|text\/plain)\s*(?:;|$)/i.test(contentType))throw new AccessError(415,'Định dạng dữ liệu không được hỗ trợ.');
          let body:unknown;
          try{body=await req.clone().json();}catch{}
          if(requiresAdminAction(body))required='admin';
        }
      }
      if(!hasPermission(user.role,user.permissions,required,pathname))throw new AccessError(403,'Tài khoản không có quyền thực hiện thao tác này.');
      response=await handler(req,context as C);
      const network=/^\/api\/(unifi|mikrotik)\//.exec(pathname)?.[1] as 'unifi'|'mikrotik'|undefined;
      if(network && !canAccessFeature(user.role,user.permissions,network,'edit') && response.headers.get('content-type')?.includes('application/json')){
        const headers=new Headers(response.headers);headers.delete('content-length');
        response=new NextResponse(JSON.stringify(redactSecrets(await response.clone().json())),{status:response.status,headers});
      }
    } catch(error) {response=errorResponse(error);}
    // Include rejected requests and handler failures in error/latency counters.
    if(process.env.MONITOR_PROCESS_ENABLED!=='false')void import('@/lib/monitor/process').then(m=>m.recordApiRequest(Date.now()-started,response.status)).catch(()=>{});
    return response;
  };
}
