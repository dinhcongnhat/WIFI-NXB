import {isMeetingCampaignId} from '@/lib/attendance/meeting-campaign';
import {hasAttendanceGuestSkip} from '@/lib/attendance/guest-skip';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isVideoWatched } from '@/lib/redis';
import { hasPublishedGate, parseDevice, PortalContextError, requiresSignedPortalSession, resolvePortalAccess } from '@/lib/attendance/runtime';
import { normalizeRedirectUrl, resolvePortalFallbackUrl } from '@/lib/redirect-url';
import { buildLegacyHotspotLoginRedirect } from '@/lib/network/legacy-hotspot-redirect';

import {GuestClientPendingError,GuestPortalChangedError,normalizeMac,validMac} from '@/lib/network/campaign-hotspot-policy';
import {changedPortalResponse} from '@/lib/network/portal-connection-pending';
import { authorizeUnifiPortal, CampaignHotspotError, isUnifiPortalRequest } from '@/lib/network/campaign-hotspot';
import {assertPortalRequestSource,resolveSealedRequestSource} from '@/lib/network/portal-source';
import {gatewayForIp} from '@/lib/network/hotspot-gateway';
import {createPortalRequestTiming} from '@/lib/portal-request-timing';
import { withSourceRateLimit } from '@/lib/request-rate-limit';

export const dynamic = 'force-dynamic';

async function handlePOST(req: NextRequest) {
  const timing=createPortalRequestTiming('login');
  try {
    const body = await req.json();
    const firstString = (...values: unknown[]) => {
      for (const value of values) {
        if (typeof value === 'string' && value.trim().length > 0) {
          return value.trim();
        }
      }
      return '';
    };

    const mac = firstString(body?.mac, body?.['mac-address'], body?.macAddress, body?.MAC);
    const ip = firstString(body?.ip, body?.['ip-address'], body?.ipAddress, body?.IP);
    const ssid = firstString(body?.ssid, body?.SSID, body?.['ssid-name']);
    const phone = firstString(body?.phone);
    const linkLogin = firstString(
      body?.linkLogin,
      body?.['link-login'],
      body?.linklogin,
      body?.linkLoginOnly,
      body?.['link-login-only']
    );
    const trial = firstString(
      body?.trial,
      body?.['link-trial'],
      body?.linktrial,
      body?.['link-login-only'],
      body?.linkLoginOnly
    );
    const campaignId = firstString(body?.campaignId, body?.['campaign-id']);
    const portalSessionId = firstString(body?.portalSessionId, body?.sessionId);
    const unifiSite = firstString(body?.unifiSite, body?.site);
    // MikroTik gateway clients are named by the router at /api/connect, never by this body (F-5f8f6bc864).
    if (gatewayForIp(resolveSealedRequestSource(req))) return NextResponse.json({ success: false, error: 'Signed portal session required' }, { status: 403 });
    const unifiRequest = isUnifiPortalRequest(portalSessionId, unifiSite);
    if (unifiRequest && (!portalSessionId || !mac)) throw new CampaignHotspotError('Signed UniFi portal session required');
    if(unifiRequest)await timing.measure('source',()=>assertPortalRequestSource(req,mac));

    if (!mac && !trial && !linkLogin) {
      return NextResponse.json(
        {
          success: false,
          error: 'Thiếu thông tin đăng nhập hotspot (cần mac hoặc trial/link-login)',
        },
        { status: 400 }
      );
    }

    if (!portalSessionId && !ssid) return NextResponse.json({ success: false, error: 'Signed portal session required' }, { status: 403 });
    const device = body?.device ? parseDevice(body.device) : undefined;
    const runtime = await timing.measure('context',()=>resolvePortalAccess(prisma, { ssid, mac, device, unifiSite, apMac: firstString(body?.apMac, body?.['ap-mac']), campaignId }, portalSessionId));
    if (!runtime) return NextResponse.json({ success: false, error: 'Invalid or expired portal session' }, { status: 400 });
    if (!runtime.effectiveTemplateId) return NextResponse.json({ success: false, error: 'No published portal is configured for this network' }, { status: 403 });
    if (runtime.attendanceAmbiguous) return NextResponse.json({ success: false, error: 'Attendance network context is ambiguous' }, { status: 403 });
    if (!portalSessionId && requiresSignedPortalSession(runtime)) return NextResponse.json({ success: false, error: 'Signed portal session required' }, { status: 403 });
    const campaign = runtime.campaign;
    if (hasPublishedGate(runtime.layout, 'video_gate', runtime.device)) {
      if (!portalSessionId || !(await isVideoWatched(`${runtime.portalSessionId}:${mac.toLowerCase().replace(/-/g, ':') || 'unknown-client'}`))) {
        return NextResponse.json({ success: false, error: 'Video not watched' }, { status: 403 });
      }
    }
    if(runtime.strictMeetingAttendanceRequired&&!runtime.isAlreadyRegistered&&!runtime.isGuest){
      return NextResponse.json({success:false,error:'Attendance registration required'},{status:403,headers:{'Cache-Control':'no-store'}});
    }
    if (runtime.attendanceSession && hasPublishedGate(runtime.layout, 'attendance_gate', runtime.device) && !runtime.isAlreadyRegistered && !runtime.strictMeetingAttendanceRequired && !(await hasAttendanceGuestSkip(runtime.portalSessionId))) {
      return NextResponse.json({ success: false, error: 'Attendance registration required' }, { status: 403 });
    }

    if(unifiRequest)await timing.measure('source',()=>assertPortalRequestSource(req,mac));
    const unifiAuthorization = unifiRequest ? await timing.measure('authorization',()=>authorizeUnifiPortal(portalSessionId)) : null;

    // Only a signed portal session (verified by resolvePortalAccess) may name a device in
    // WifiUser/Log: unsigned legacy bodies could overwrite any MAC's record (F-5f8f6bc864).
    const recordable = !!portalSessionId && validMac(normalizeMac(mac));
    // Upsert wifi user
    if (recordable) {
      await prisma.wifiUser.upsert({
        where: { mac },
        update: { ip: ip || undefined, phone: phone || undefined },
        create: { mac, ip, phone },
      });
    }

    // Log the login
    if (campaign && !isMeetingCampaignId(campaign.id) && recordable) {
      await prisma.log.create({
        data: {
          mac,
          campaignId: campaign.id,
          phone,
          metadata: { ip, ssid, linkLogin },
        },
      });
    }

    // Always return users to configured portal/campaign redirect after authorization.
    // Never send them back to raw trial/link-login URLs (can be OS connectivity pages).
    const finalRedirect =
      normalizeRedirectUrl(campaign?.redirectUrl) ||
      resolvePortalFallbackUrl(process.env.NEXT_PUBLIC_APP_URL);

    if (unifiAuthorization) return NextResponse.json({ success: true, data: unifiAuthorization });

    const trialRedirect = await buildLegacyHotspotLoginRedirect(trial, finalRedirect, mac);
    if (trialRedirect) {
      return NextResponse.json({
        success: true,
        data: { redirect: trialRedirect },
      });
    }

    const linkLoginRedirect = await buildLegacyHotspotLoginRedirect(linkLogin, finalRedirect, mac);
    if (linkLoginRedirect) {
      return NextResponse.json({
        success: true,
        data: { redirect: linkLoginRedirect },
      });
    }

    // No trial/link-login URL and no MAC — cannot authorize
    return NextResponse.json(
      {
        success: false,
        error: 'Không có thông tin link hotspot hợp lệ để xác thực truy cập. Vui lòng kết nối lại WiFi.',
      },
      { status: 400 }
    );
  } catch (error) {
    if(error instanceof GuestPortalChangedError)return changedPortalResponse(req,error.context);
    if(error instanceof GuestClientPendingError)return NextResponse.json({success:false,pending:true,code:'UNIFI_AUTHORIZING',error:error.message},{status:202,headers:{'Cache-Control':'no-store','Retry-After':'2'}});
    if (error instanceof CampaignHotspotError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (error instanceof PortalContextError) return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    console.error('Login error:', error);
    return NextResponse.json(
      { success: false, error: 'Login failed' },
      { status: 500 }
    );
  } finally {timing.finish();}
}
export const POST = withSourceRateLimit('portalWrite', handlePOST);
