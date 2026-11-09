import {isMeetingCampaignId} from '@/lib/attendance/meeting-campaign';
import {hasAttendanceGuestSkip} from '@/lib/attendance/guest-skip';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isVideoWatched } from '@/lib/redis';
import { cleanMac, hasPublishedGate, parseDevice, PortalContextError, requiresSignedPortalSession, resolvePortalAccess } from '@/lib/attendance/runtime';
import { normalizeRedirectUrl, resolvePortalFallbackUrl } from '@/lib/redirect-url';

import { authorizeUnifiPortal, CampaignHotspotError, isUnifiPortalRequest } from '@/lib/network/campaign-hotspot';
import {GuestClientPendingError,GuestAuthorizationPendingError,GuestPortalChangedError} from '@/lib/network/campaign-hotspot-policy';
import {changedPortalResponse,portalConnectionFailure,portalConnectionPending,refreshedPortalUrl} from '@/lib/network/portal-connection-pending';
import { wifiConnectionSuccess } from '@/lib/network/portal-success';
import {assertPortalRequestSource} from '@/lib/network/portal-source';
import {createPortalRequestTiming} from '@/lib/portal-request-timing';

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
export async function GET(req: NextRequest) {
  const timing=createPortalRequestTiming('connect');
  const startedAt=Date.now();
  let auditMac:string|undefined;
  try {
    const { searchParams } = new URL(req.url);

    const pickFirst = (...keys: string[]) => {
      for (const key of keys) {
        const value = searchParams.get(key);
        if (value && value.trim()) return value.trim();
      }
      return '';
    };

    const mac = pickFirst('mac', 'MAC', 'mac-address', 'macaddress', 'client-mac');
    const ip = pickFirst('ip', 'IP', 'ip-address', 'client-ip');
    const ssid = pickFirst('ssid', 'SSID', 'ssid-name');
    const phone = pickFirst('phone');
    const trial = pickFirst('trial', 'link-trial', 'linktrial');
    const linkLogin = pickFirst('link-login', 'link-login-only', 'linklogin', 'linkLogin');
    const campaignId = pickFirst('campaignId', 'campaign-id');
    const redirectUrlParam = pickFirst('redirectUrl');
    const portalSessionId = pickFirst('portalSessionId', 'sessionId');
    const unifiSite = pickFirst('unifiSite', 'site');
    const unifiRequest = isUnifiPortalRequest(portalSessionId, unifiSite);
    if (unifiRequest && (!portalSessionId || !mac)) throw new CampaignHotspotError('Signed UniFi portal session required');
    if(unifiRequest)await timing.measure('source',()=>assertPortalRequestSource(req,mac));

    if (!mac && !trial && !linkLogin) {
      // No way to authorize — redirect to portal with error
      const fallback = resolvePortalFallbackUrl(process.env.NEXT_PUBLIC_APP_URL);
      return NextResponse.redirect(fallback, 302);
    }

    if (!portalSessionId && !ssid) return portalConnectionFailure(req,403,'Hãy mở lại trang WiFi để bắt đầu phiên xác thực mới.');
    const device = pickFirst('device') ? parseDevice(pickFirst('device')) : undefined;
    const runtime = await timing.measure('context',()=>resolvePortalAccess(prisma, { ssid, mac, device, unifiSite, apMac: pickFirst('apMac', 'ap-mac', 'ap'), campaignId }, portalSessionId));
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
    if (runtime.attendanceSession && hasPublishedGate(runtime.layout, 'attendance_gate', runtime.device) && !runtime.isAlreadyRegistered && !(await hasAttendanceGuestSkip(runtime.portalSessionId))) {
      return portalConnectionFailure(req,403,'Bạn cần hoàn tất điểm danh trước khi kết nối. Hãy mở lại trang WiFi.');
    }

    if(unifiRequest)await timing.measure('source',()=>assertPortalRequestSource(req,mac));
    const unifiAuthorization = unifiRequest ? await timing.measure('authorization',()=>authorizeUnifiPortal(portalSessionId)) : null;

    // Upsert wifi user
    if (mac) {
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
    if (campaign && !isMeetingCampaignId(campaign.id) && mac) {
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
      normalizeRedirectUrl(redirectUrlParam) ||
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

    // Helper: check if a string is a valid HTTP(S) URL
    const isValidUrl = (s: string) => /^https?:\/\//i.test(s);

    // Pick the best hotspot login URL, filtering out non-URL values like "yes"/"no"
    const linkLoginOnly = pickFirst('link-login-only', 'linkLoginOnly');
    const candidates = [trial, linkLoginOnly, linkLogin].filter(u => u && isValidUrl(u));
    const hotspotLoginUrl = candidates[0] || '';

    if (hotspotLoginUrl) {
      try {
        const loginUrl = new URL(hotspotLoginUrl);
        loginUrl.searchParams.set('dst', finalRedirect);
        if (mac) {
          loginUrl.searchParams.set('username', `T-${mac.trim().toUpperCase()}`);
        }

        console.log(`[connect] ✅ Redirecting MAC=${mac} IP=${ip} → trial login ${loginUrl.toString()}`);

        return NextResponse.redirect(loginUrl.toString(), 302);
      } catch {
        // URL parsing failed, try raw concatenation
        const separator = hotspotLoginUrl.includes('?') ? '&' : '?';
        let redirectTarget = `${hotspotLoginUrl}${separator}dst=${encodeURIComponent(finalRedirect)}`;
        if (mac) {
          redirectTarget += `&username=T-${encodeURIComponent(mac.trim().toUpperCase())}`;
        }

        console.log(`[connect] ✅ Redirecting MAC=${mac} IP=${ip} → trial login (raw) → ${redirectTarget}`);

        return NextResponse.redirect(redirectTarget, 302);
      }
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
