import {markPortalActivity} from '@/lib/network/portal-recovery';
import { NextRequest, NextResponse } from 'next/server';
import { normalizeStoredMedia } from '@/lib/template-publishing';
import { prisma } from '@/lib/prisma';
import { normalizeRedirectUrl } from '@/lib/redirect-url';
import { attendanceSessionDto, parseDevice, PortalContextError, resolvePortalRuntime } from '@/lib/attendance/runtime';
import { createPresetDocument } from '@/lib/template-presets';
import { isTemplateDocumentV2 } from '@/lib/template-document';
import { isTemplateConfig } from '@/types';
import { CampaignHotspotError, inspectUnifiPortal } from '@/lib/network/campaign-hotspot';
import {readDeviceExemption} from '@/lib/network/unifi-exempt-store';
import {authorizeTimedGuest,isGuestResetRequired} from '@/lib/network/campaign-sessions';
import {controllerRows} from '@/lib/network/campaign-hotspot';
import {validGuestClient} from '@/lib/network/campaign-hotspot-policy';
import {resolvePortalFallbackUrl} from '@/lib/redirect-url';
import { GuestClientPendingError } from '@/lib/network/campaign-hotspot-policy';
import {resumeTimedGuest} from '@/lib/network/campaign-session-roaming';
import {readUnifiPortalAssociation} from '@/lib/network/unifi-portal-association';
import {assertPortalRequestSource,resolveSealedRequestSource} from '@/lib/network/portal-source';
import {gatewayForIp,isGatewaySsid,readHotspotSession,resolveHotspotHost} from '@/lib/network/hotspot-gateway';
import {resumeGatewaySession} from '@/lib/network/hotspot-gateway-sessions';
import {createPortalRequestTiming} from '@/lib/portal-request-timing';
import { withSourceRateLimit } from '@/lib/request-rate-limit';

export const dynamic = 'force-dynamic';

async function handleGET(req: NextRequest) {
  const timing=createPortalRequestTiming('portal');
  try {
    const { searchParams } = new URL(req.url);
    const pickFirst = (...keys: string[]) => keys.map(key => searchParams.get(key)?.trim()).find(Boolean) || '';
    // MikroTik Hotspot gateway: identity comes from the sealed source IP and the
    // router's host table only; URL parameters are ignored for these networks.
    const gatewayIp = resolveSealedRequestSource(req);
    const gateway = gatewayForIp(gatewayIp);
    const ssid = gateway ? gateway.ssid : pickFirst('ssid', 'SSID', 'ssid-name', 'called-station-id');
    const mac = gateway ? await timing.measure('source',()=>resolveHotspotHost(gatewayIp!,gateway)) : pickFirst('mac', 'MAC', 'mac-address', 'macaddress', 'client-mac');
    const ip = gateway ? gatewayIp! : pickFirst('ip', 'IP', 'ip-address', 'client-ip');
    let apMac = gateway ? '' : pickFirst('apMac', 'ap-mac', 'ap', 'AP');
    const unifiSite = gateway ? '' : pickFirst('unifiSite', 'site');
    // Without a sealed gateway or a UniFi site nothing proves the visitor's network:
    // bind any MAC to its source, refuse gateway SSIDs and never resolve meetings (F-c1aba02a01).
    const verifiedNetwork = !!gateway || !!unifiSite;
    if(!verifiedNetwork && isGatewaySsid(ssid))throw new CampaignHotspotError('Không xác minh được nguồn kết nối WiFi. Vui lòng thử lại.',403);
    if(unifiSite || (!gateway && mac))await timing.measure('source',()=>assertPortalRequestSource(req,mac));
    const templateId = unifiSite || gateway ? '' : pickFirst('templateId', 'template_id', 'template', 'id');
    const unifi = unifiSite ? await timing.measure('context',()=>inspectUnifiPortal({ mac, ssid, apMac, unifiSite },true,true)) : null;
    if(unifi)apMac=unifi.resolvedApMac||apMac;
    if(unifi?.liveVerified)await timing.measure('source',()=>assertPortalRequestSource(req,mac));
    if(unifi)await markPortalActivity({connectionId:unifi.connectionId,site:unifiSite,mac}).catch(()=>{});
    const runtime = await timing.measure('context',()=>resolvePortalRuntime(prisma, {
      ssid,
      mac,
      apMac,
      templateId: templateId || undefined,
      campaignId: unifi?.campaign.id,
      unifiSite,
      device: parseDevice(searchParams.get('device')),
      ...(gateway ? { gateway: gateway.server } : {}),
      ...(verifiedNetwork ? {} : { attendance: false }),
    }));
    // Campaign, meeting conflict and AP scope must match before any auto-authorization (F-40192630e0).
    if (unifi && runtime.campaign?.id !== unifi.campaign.id) throw new CampaignHotspotError('Portal campaign does not match the live network');
    const unifiAutoAuthorize = !!unifi?.liveVerified && !runtime.attendanceAmbiguous && !runtime.attendanceScopeExcluded;
    if(gateway&&!runtime.attendanceSession&&runtime.campaign){
      // Already authorized on the router: reopening the portal goes straight on.
      const active=await readHotspotSession(ip,gateway).catch(()=>null)??(await resumeGatewaySession(ip,gateway).catch(()=>false)?await readHotspotSession(ip,gateway).catch(()=>null):null);
      if(active?.mac===mac)return NextResponse.json({success:true,data:{bypass:true,redirectUrl:normalizeRedirectUrl(runtime.campaign.redirectUrl)||resolvePortalFallbackUrl(process.env.NEXT_PUBLIC_APP_URL)}},{headers:{'Cache-Control':'no-store'}});
    }

    if(unifi && unifiAutoAuthorize && !runtime.strictMeetingAttendanceRequired && await readDeviceExemption({connectionId:unifi.connectionId,site:unifiSite,mac}) && !await isGuestResetRequired({connectionId:unifi.connectionId,site:unifiSite,mac})){
      await timing.measure('authorization',()=>authorizeTimedGuest({campaignId:unifi.campaign.id,connectionId:unifi.connectionId,site:unifiSite,wlanId:unifi.wlan._id,ssid,mac,apMac},unifi.client,new Date(unifi.campaign.endTime),async()=>validGuestClient({mac,ssid,apMac,unifiSite},controllerRows(await unifi.client.siteRequest('stat/sta')),unifiSite),true));
      return NextResponse.json({success:true,data:{bypass:true,redirectUrl:normalizeRedirectUrl((unifi.campaign as {redirectUrl?:string|null}).redirectUrl)||resolvePortalFallbackUrl(process.env.NEXT_PUBLIC_APP_URL)}},{headers:{'Cache-Control':'no-store'}});
    }
    if(unifi && unifiAutoAuthorize && (!runtime.strictMeetingAttendanceRequired || runtime.isAlreadyRegistered || runtime.isGuest)){
      const resumed=await timing.measure('authorization',()=>resumeTimedGuest({campaignId:unifi.campaign.id,connectionId:unifi.connectionId,site:unifiSite,wlanId:unifi.wlan._id,ssid,mac,apMac},unifi.client,new Date(unifi.campaign.endTime),confirm=>readUnifiPortalAssociation(unifi.client,unifi.connectionId,{mac,ssid,apMac,unifiSite},unifi.wlan._id,undefined,confirm)));
      if(resumed==='authorized')return NextResponse.json({success:true,data:{bypass:true,redirectUrl:normalizeRedirectUrl((unifi.campaign as {redirectUrl?:string|null}).redirectUrl)||resolvePortalFallbackUrl(process.env.NEXT_PUBLIC_APP_URL)}},{headers:{'Cache-Control':'no-store'}});
      if(resumed==='pending')throw new GuestClientPendingError();
    }
    const preset = pickFirst('preset', 'presetId');

    let layout = runtime.layout ? normalizeStoredMedia(runtime.layout) : null;
    if (!layout || (!isTemplateDocumentV2(layout) && !isTemplateConfig(layout))) {
      try {
        layout = createPresetDocument(preset || 'van-hoa-doc');
      } catch {
        layout = createPresetDocument('van-hoa-doc');
      }
    }

    const params = {
      mac,
      ip,
      ssid,
      apMac,
      device: runtime.device,
      unifiSite,
      'link-login': pickFirst('link-login', 'linklogin', 'link_login', 'linkLogin'),
      'link-login-only': pickFirst('link-login-only', 'linkLoginOnly'),
      'link-orig': pickFirst('link-orig', 'linkorig', 'link_orig', 'linkOrig'),
      trial: pickFirst('trial', 'link-trial', 'linktrial'),
    };

    return NextResponse.json({
      success: true,
      data: {
        layout,
        connectionPending:unifi?.liveVerified===false,
        templateId: runtime.effectiveTemplateId,
        effectiveTemplateId: runtime.effectiveTemplateId,
        publishedRevisionId: runtime.publishedRevisionId,
        portalSessionId: runtime.portalSessionId,
        campaignId: runtime.campaign?.id || null,
        redirectUrl: normalizeRedirectUrl(runtime.campaign?.redirectUrl) || '',
        params,
        attendanceSession: runtime.attendanceSession ? attendanceSessionDto(runtime.attendanceSession) : null,
        isAlreadyRegistered: runtime.isAlreadyRegistered || runtime.isGuest,
        isGuest: runtime.isGuest,
        attendanceAmbiguous: runtime.attendanceAmbiguous,
      },
    });
  } catch (error) {
    if (error instanceof GuestClientPendingError) return NextResponse.json(
      { success: false, error: error.message, code: 'UNIFI_CLIENT_PENDING' },
      { status: error.status, headers: { 'Retry-After': '2', 'Cache-Control': 'no-store' } }
    );
    if (error instanceof CampaignHotspotError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    if (error instanceof PortalContextError) return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    console.error('Portal API error:', error);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  } finally {timing.finish();}
}
export const GET = withSourceRateLimit('portalRead', handleGET);
