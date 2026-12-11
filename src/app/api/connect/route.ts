import {readPortalSessionId} from '@/lib/attendance/runtime';
import {acceptPortalGrant,portalDurableConnectEnabled} from '@/lib/network/portal-grant-attempts';
import {publishedCountdownAllowed} from '@/lib/portal-countdown-policy';
import {portalGrantResponse} from '@/lib/network/portal-grant-response';
import {resolveConnection} from '@/lib/network/connections';
import {readSessionPolicyConfig,sessionPolicyKey} from '@/lib/network/campaign-session-policy';
import {isMeetingCampaignId} from '@/lib/attendance/meeting-campaign';
import {hasAttendanceGuestSkip} from '@/lib/attendance/guest-skip';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isVideoWatched } from '@/lib/redis';
import { cleanMac, hasPublishedGate, parseDevice, PortalContextError, requiresSignedPortalSession, resolvePortalAccess } from '@/lib/attendance/runtime';
import { normalizeRedirectUrl, resolvePortalFallbackUrl } from '@/lib/redirect-url';
import { buildLegacyHotspotLoginRedirect } from '@/lib/network/legacy-hotspot-redirect';

import { authorizeUnifiPortal, CampaignHotspotError, isUnifiPortalRequest } from '@/lib/network/campaign-hotspot';
import {GuestClientPendingError,GuestAuthorizationPendingError,GuestPortalChangedError,normalizeMac,validMac} from '@/lib/network/campaign-hotspot-policy';
import {changedPortalResponse,portalConnectionFailure,portalConnectionPending,refreshedPortalUrl} from '@/lib/network/portal-connection-pending';
import { wifiConnectionSuccess } from '@/lib/network/portal-success';
import {assertPortalRequestSource,resolveSealedRequestSource} from '@/lib/network/portal-source';
import {gatewayForIp,gatewayGrantWindow,resolveHotspotHost} from '@/lib/network/hotspot-gateway';
import {grantGatewaySession} from '@/lib/network/hotspot-gateway-sessions';
import {assertManagedMeetingAdmission} from '@/lib/attendance/meeting-admission';
import {createPortalRequestTiming} from '@/lib/portal-request-timing';
import {GET as grantStatus} from './status/route';
import {wakePortalGrantWorker} from '@/lib/network/portal-grant-worker';
import { withSourceRateLimit } from '@/lib/request-rate-limit';

export const dynamic = 'force-dynamic';

/**
 * GET /api/connect
 *
 * A redirect-based login endpoint that works reliably in captive portal browsers.
 * Instead of requiring a fetch() POST call (which can fail in restricted captive
 * portal WebView environments), the "Kết nối ngay" button navigates here directly.
 *
 * This endpoint:
 *   1. Logs the connection attempt
 *   2. Upserts the WiFi user record
 *   3. Redirects the browser to MikroTik trial login URL (creates active session)
 *
 * NOTE: We intentionally do NOT use ip-binding bypass. Instead, we redirect
 * to the MikroTik trial login URL which creates a proper active user session.
 * This allows admin to force re-authentication by clearing active sessions.
 *
 * Query parameters:
 *   - mac:        Client MAC address
 *   - ip:         Client IP address
 *   - trial:      MikroTik trial login URL
 *   - link-login: MikroTik link-login URL (used as fallback)
 *   - ssid:       WiFi network name
 *   - phone:      (optional) phone number
 *   - campaignId: (optional) campaign ID
 */
async function handleGET(req: NextRequest) {
  const timing=createPortalRequestTiming('connect');
  const startedAt=Date.now();
  let auditMac:string|undefined;
  try {
    const { searchParams } = new URL(req.url);
    if(searchParams.has('attemptId'))return grantStatus(req);

    const pickFirst = (...keys: string[]) => {
      for (const key of keys) {
        const value = searchParams.get(key);
        if (value && value.trim()) return value.trim();
      }
      return '';
    };

    // MikroTik Hotspot gateway: the router's host table, not the URL, names the device.
    const gatewayIp = resolveSealedRequestSource(req);
    const gateway = gatewayForIp(gatewayIp);
    const gatewayMac = gateway ? await timing.measure('source',()=>resolveHotspotHost(gatewayIp!,gateway)) : '';
    const mac = gateway ? gatewayMac : pickFirst('mac', 'MAC', 'mac-address', 'macaddress', 'client-mac');
    const ip = gateway ? gatewayIp! : pickFirst('ip', 'IP', 'ip-address', 'client-ip');
    const ssid = gateway ? gateway.ssid : pickFirst('ssid', 'SSID', 'ssid-name');
    const phone = pickFirst('phone');
    const trial = pickFirst('trial', 'link-trial', 'linktrial');
    const linkLogin = pickFirst('link-login', 'link-login-only', 'linklogin', 'linkLogin');
    const campaignId = pickFirst('campaignId', 'campaign-id');
    const portalSessionId = pickFirst('portalSessionId', 'sessionId')||req.headers.get('x-portal-session')||'';
    const unifiSite = gateway ? '' : pickFirst('unifiSite', 'site');
    const unifiRequest = isUnifiPortalRequest(portalSessionId, unifiSite);
    if (unifiRequest && (!portalSessionId || !mac)) throw new CampaignHotspotError('Signed UniFi portal session required');
    const requestSourceIp=unifiRequest?await timing.measure('source',()=>assertPortalRequestSource(req,mac)):null;

    if (!mac && !trial && !linkLogin) {
      // No way to authorize — redirect to portal with error
      const fallback = resolvePortalFallbackUrl(process.env.NEXT_PUBLIC_APP_URL);
      return NextResponse.redirect(fallback, 302);
    }

    if (!portalSessionId && !ssid) return portalConnectionFailure(req,403,'Hãy mở lại trang WiFi để bắt đầu phiên xác thực mới.');
    const device = pickFirst('device') ? parseDevice(pickFirst('device')) : undefined;
    const runtime = await timing.measure('context',()=>resolvePortalAccess(prisma, { ssid, mac, device, unifiSite, apMac: pickFirst('apMac', 'ap-mac', 'ap'), campaignId, ...(gateway?{gateway:gateway.server}:{}) }, portalSessionId));
    if (!runtime){const fresh=unifiRequest?refreshedPortalUrl(portalSessionId):null;if(fresh&&req.headers.get('accept')?.includes('application/json'))return NextResponse.json({success:false,code:'PORTAL_SESSION_REFRESH',portalUrl:fresh},{status:409});if(fresh)return new NextResponse(null,{status:303,headers:{Location:fresh,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});return portalConnectionFailure(req,400,'Phiên xác thực đã hết hạn. Hãy mở lại trang WiFi.');}
    if(unifiRequest)auditMac=cleanMac(mac)||undefined;
    if (!runtime.effectiveTemplateId) return portalConnectionFailure(req,403,'WiFi này chưa có mẫu được xuất bản. Vui lòng liên hệ quản trị viên.');
    if (runtime.attendanceAmbiguous) return portalConnectionFailure(req,403,'Chưa xác định được phiên điểm danh cho WiFi này. Vui lòng liên hệ quản trị viên.');
    if (!portalSessionId && requiresSignedPortalSession(runtime)) return portalConnectionFailure(req,403,'Hãy mở lại trang WiFi để bắt đầu phiên xác thực mới.');
    const campaign = runtime.campaign;
    if (hasPublishedGate(runtime.layout, 'video_gate', runtime.device)) {
      if (!portalSessionId || !(await isVideoWatched(`${runtime.portalSessionId}:${cleanMac(mac) || 'unknown-client'}`))) {
        return portalConnectionFailure(req,403,'Bạn cần hoàn tất bước xem video trước khi kết nối. Hãy mở lại trang WiFi.');
      }
    }
    if (runtime.attendanceSession && !runtime.isAlreadyRegistered && !runtime.isGuest && (runtime.strictMeetingAttendanceRequired || hasPublishedGate(runtime.layout, 'attendance_gate', runtime.device) && !(await hasAttendanceGuestSkip(runtime.portalSessionId)))) {
      return portalConnectionFailure(req,403,'Bạn cần hoàn tất điểm danh trước khi kết nối. Hãy mở lại trang WiFi.');
    }

    if(gateway){
      if(!campaign)return portalConnectionFailure(req,403,'WiFi này chưa có chiến dịch đang chạy.');
      auditMac=cleanMac(mac)||undefined;
      if(readPortalSessionId(portalSessionId)?.gateway!==gateway.server)return portalConnectionFailure(req,403,'Hãy mở lại trang WiFi để bắt đầu phiên xác thực mới.');
      // Same final fence as the UniFi grant: meeting WiFi needs a registration or an admitted guest.
      await assertManagedMeetingAdmission({campaignId:campaign.id,site:'default',ssid,mac,apMac:'',gateway:true});
      const {minutes,expiresAt}=await timing.measure('context',()=>gatewayGrantWindow(campaign,mac));
      await timing.measure('authorization',()=>grantGatewaySession({campaignId:campaign.id,network:gateway,mac,ip,minutes,expiresAt,resetEpoch:readPortalSessionId(portalSessionId)?.resetEpoch}));
      await Promise.allSettled([
        prisma.wifiUser.upsert({where:{mac},update:{ip,phone:phone||undefined},create:{mac,ip,phone}}),
        ...(!isMeetingCampaignId(campaign.id)?[prisma.log.create({data:{mac,campaignId:campaign.id,phone,metadata:{ip,ssid,method:'mikrotik-hotspot',server:gateway.server,minutes}}})]:[]),
      ]);
      console.info('[portal-connect]',{outcome:'authorized',gateway:gateway.server,mac:auditMac,minutes,durationMs:Date.now()-startedAt});
      return wifiConnectionSuccess(normalizeRedirectUrl(campaign.redirectUrl)||resolvePortalFallbackUrl(process.env.NEXT_PUBLIC_APP_URL),req);
    }

    const countdownRequest=pickFirst('countdown')==='true';
    if(countdownRequest&&(!unifiRequest||!publishedCountdownAllowed(runtime.layout,runtime.device,pickFirst('countdownElementId'))))return portalConnectionFailure(req,403,'Chế độ đếm ngược chưa được bật cho nút này trong mẫu đã xuất bản.');
    if(unifiRequest&&(portalDurableConnectEnabled(mac)||countdownRequest&&req.method==='POST'&&process.env.PORTAL_DURABLE_CONNECT_ENABLED==='true')){
      const sourceIp=requestSourceIp;
      const signed=readPortalSessionId(portalSessionId);
      if(!signed||!campaign)throw new CampaignHotspotError('Invalid signed consent',403);
      const connection=await resolveConnection('UNIFI');
      const policy=readSessionPolicyConfig((await prisma.systemSetting.findUnique({where:{key:sessionPolicyKey(campaign.id)}}))?.value);
      const row=await acceptPortalGrant(prisma,{token:portalSessionId,context:signed,connectionId:connection.id,wlanId:campaign.wlanConfId||'',sourceIp,expiresAt:new Date(Math.min(new Date(campaign.endTime).getTime(),Date.now()+policy.sessionMinutes*60000))});
      wakePortalGrantWorker();
      // Small DB-only audit writes do not block on AP/Controller I/O. Stable
      // attempt ID prevents logs multiplying when a response is lost or retried.
      await Promise.allSettled([
        prisma.wifiUser.upsert({where:{mac},update:{ip:sourceIp||ip||undefined,phone:phone||undefined},create:{mac,ip:sourceIp||ip,phone}}),
        ...(!isMeetingCampaignId(campaign.id)?[prisma.log.upsert({where:{id:row.id},update:{},create:{id:row.id,mac,campaignId:campaign.id,phone,metadata:{ip:sourceIp||ip,ssid,method:'durable-portal',attemptId:row.id}}})]:[]),
      ]);
      return portalGrantResponse(req,row);
    }
    if(unifiRequest)await timing.measure('source',()=>assertPortalRequestSource(req,mac));
    const unifiAuthorization = unifiRequest ? await timing.measure('authorization',()=>authorizeUnifiPortal(portalSessionId)) : null;

    // Only a signed portal session (verified by resolvePortalAccess) may name a device in
    // WifiUser/Log: unsigned legacy queries could overwrite any MAC's record (F-5f8f6bc864).
    const recordable = !!portalSessionId && validMac(normalizeMac(mac));
    // Upsert wifi user
    if (recordable) {
      try {
        await prisma.wifiUser.upsert({
          where: { mac },
          update: { ip: ip || undefined, phone: phone || undefined },
          create: { mac, ip, phone },
        });
      } catch (e) {
        console.error('Upsert wifi user error:', e);
      }
    }

    // Log the connection
    if (campaign && !isMeetingCampaignId(campaign.id) && recordable) {
      try {
        await prisma.log.create({
          data: {
            mac,
            campaignId: campaign.id,
            phone,
            metadata: { ip, ssid, linkLogin, method: 'get-redirect-trial' },
          },
        });
      } catch (e) {
        console.error('Log creation error:', e);
      }
    }

    // Build the final destination URL after hotspot authorization
    const finalRedirect =
      normalizeRedirectUrl(campaign?.redirectUrl) ||
      'https://www.nxbctqg.org.vn/';

    if (unifiAuthorization){console.info('[portal-connect]',{outcome:'authorized',mac:auditMac,durationMs:Date.now()-startedAt});return wifiConnectionSuccess(unifiAuthorization.redirect,req);}

    // ──────────────────────────────────────────────────────────────────
    // Strategy: Redirect to MikroTik trial login URL (active session)
    // This creates a proper hotspot active user session on the router.
    // The session has a time limit and can be cleared by admin.
    //
    // MikroTik variables:
    //   $(trial) = "yes" or "no" (just a flag, NOT a URL)
    //   $(link-login-only) = the actual trial login URL e.g. "http://10.10.20.1/login?..."
    //   $(link-login) = login URL with dst parameter
    // ──────────────────────────────────────────────────────────────────

    // Public callbacks may only select an explicitly configured router origin.
    const linkLoginOnly = pickFirst('link-login-only', 'linkLoginOnly');
    for (const candidate of [trial, linkLoginOnly, linkLogin]) {
      const redirect = await buildLegacyHotspotLoginRedirect(candidate, finalRedirect, mac);
      if (redirect) return NextResponse.redirect(redirect, 302);
    }

    // ──────────────────────────────────────────────────────────────────
    // Fallback: Direct redirect (no valid trial URL available)
    // This should rarely happen if MikroTik is configured correctly
    // ──────────────────────────────────────────────────────────────────
    console.warn(`[connect] ⚠️ No valid trial/link-login URL for MAC=${mac} IP=${ip}, redirecting directly to ${finalRedirect}`);
    return NextResponse.redirect(finalRedirect, 302);
  } catch (error) {
    if(error instanceof GuestPortalChangedError)return changedPortalResponse(req,error.context);
    if(error instanceof GuestClientPendingError||error instanceof CampaignHotspotError&&error.status===409){console.info('[portal-connect]',{outcome:'pending',mac:auditMac,reason:error instanceof GuestAuthorizationPendingError?'grant-propagation':error instanceof GuestClientPendingError?'association':'session-busy',durationMs:Date.now()-startedAt});return portalConnectionPending(req);}
    if(error instanceof CampaignHotspotError&&(error.status>=500||error.status===408)){console.warn('[portal-connect]',{outcome:'unavailable',mac:auditMac,status:error.status,durationMs:Date.now()-startedAt});return portalConnectionFailure(req,error.status);}
    if (error instanceof CampaignHotspotError) return portalConnectionFailure(req,error.status,error.message.startsWith('Phiên làm việc ')?error.message:'Thông tin kết nối WiFi đã thay đổi hoặc phiên đăng nhập đã hết hạn. Hãy mở lại trang WiFi để xác thực phiên mới.');
    if (error instanceof PortalContextError) return portalConnectionFailure(req,400,'Phiên kết nối WiFi đã thay đổi. Hãy mở lại trang WiFi để xác thực lại.');
    console.error('Connect redirect error:', error);
    return portalConnectionFailure(req,503);
  } finally {timing.finish();}
}

/** JSON/form POST is consent admission; durable status reads never run authorization. */
async function handlePOST(req:NextRequest){
 try{
  const length=Number(req.headers.get('content-length')||0);if(length>16384)return portalConnectionFailure(req,413);
  const text=await req.text();if(text.length>16384)return portalConnectionFailure(req,413);
  const contentType=req.headers.get('content-type')?.split(';')[0].trim();
  if(text&&!['application/json','application/x-www-form-urlencoded'].includes(contentType||''))return portalConnectionFailure(req,415);
  const body=text?(req.headers.get('content-type')?.includes('application/json')?JSON.parse(text):Object.fromEntries(new URLSearchParams(text))):{};
  if(!body||typeof body!=='object'||Array.isArray(body))return portalConnectionFailure(req,400);
  const url=new URL(req.url);for(const [key,value] of Object.entries(body)){if(typeof value==='string')url.searchParams.set(key,value);else return portalConnectionFailure(req,400);}
  return handleGET(new NextRequest(url,{method:'POST',headers:req.headers}));
 }catch{return portalConnectionFailure(req,400);}
}
// A GET that grants WiFi spends the write budget like POST (F-9367d9f741); attemptId status polls are
// delegated to /api/connect/status, which charges portalRead itself.
const writeGET=withSourceRateLimit('portalWrite', handleGET);
export const GET = (req: NextRequest) => new URL(req.url).searchParams.has('attemptId') ? handleGET(req) : writeGET(req);
export const POST = withSourceRateLimit('portalWrite', handlePOST);
