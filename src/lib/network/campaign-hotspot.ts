import {assignCampaignSessionRedirect} from './campaign-redirect-assignment';
import {isGatewaySsid} from './hotspot-gateway';
import {readUnifiPortalAssociation} from './unifi-portal-association';
import {reconnectUniFiGuest,resetUniFiGuestWithPulse} from './unifi-guest-reconnect';
import {clearUniFiGuestCache} from './unifi-guest-cache';
import type {CampaignSessionScope} from './campaign-sessions';
import {isVideoWatched} from '@/lib/redis';
import { prisma } from '@/lib/prisma';
import { UnifiClient } from '@/lib/unifi';
import { hasPublishedGate,readPortalSessionId,readEffectiveMeetingCampaigns,resolvePortalRuntime } from '@/lib/attendance/runtime';
import {withMeetingCampaigns} from '@/lib/attendance/meeting-campaign';
import { normalizeRedirectUrl, resolvePortalFallbackUrl } from '@/lib/redirect-url';
import { resolveConnection, type ResolvedConnection } from './connections';
import { CampaignHotspotError, GuestClientPendingError, GuestPortalChangedError, normalizeMac, hotspotOwnershipKey, matchCampaign, parseHotspotOwnership, validGuestClient, type GuestContext, type HotspotCampaign, type Wlan } from './campaign-hotspot-policy';

import {authorizeTimedGuest} from './campaign-sessions';
import {measurePortalAuthorization,withPortalAuthorizationTiming} from './portal-authorization-timing';
import {cacheableControllerRead,freezeShared,invalidateControllerReads,readControllerCached} from './controller-read-cache';
import {registerSharedCacheReset} from './shared-cache-registry';
/** Operational kill switch: UNIFI_CONTROLLER_READ_CACHE=false restores per-request reads. */
const controllerReadCacheEnabled=()=>process.env.UNIFI_CONTROLLER_READ_CACHE!=='false';

export { CampaignHotspotError } from './campaign-hotspot-policy';
export function configuredHotspotSites(connection: ResolvedConnection): string[] {
  const sites = [connection.config.site || process.env.UNIFI_SITE || 'default', ...(Array.isArray(connection.config.sites) ? connection.config.sites : [])];
  if (sites.some(site => typeof site !== 'string' || !/^[a-zA-Z\d_-]{1,100}$/.test(site))) throw new CampaignHotspotError('Invalid configured UniFi site', 503);
  return Array.from(new Set(sites as string[]));
}
export function hotspotClient(connection: ResolvedConnection, site: string, requestSignal?: AbortSignal): UnifiClient {
  if (!connection.isDefault || !configuredHotspotSites(connection).includes(site)) throw new CampaignHotspotError('Unknown UniFi portal site');
  const client=new UnifiClient({ controllerUrl: connection.baseUrl, username: connection.username || '', password: connection.credentials.password || '', site,
    requestSignal, rejectUnauthorized: connection.config.allowInsecure !== true, apiMode: 'legacy', apiPrefix: connection.config.apiPrefix as string | undefined, version: connection.version });
  // Share one session preparation across the parallel WLAN/client/settings reads.
  // Authentication state is never cached here: only the controller login handshake.
  const siteRequest=client.siteRequest.bind(client);
  let ready:Promise<unknown>|undefined;
  const send:typeof client.siteRequest=async(...args)=>{
    ready??=measurePortalAuthorization('controllerLogin',()=>client.login());
    await ready;
    requestSignal?.throwIfAborted();
    return siteRequest(...args);
  };
  // Configuration reads are shared briefly across concurrent portal requests;
  // a write through this client invalidates them. Station/grant reads stay live.
  const cacheScope=[connection.id,connection.baseUrl,connection.username||'',site].join('|');
  const preparedSiteRequest:typeof client.siteRequest=async(path,method,body)=>{
    if(controllerReadCacheEnabled()&&cacheableControllerRead(path,method))return readControllerCached(cacheScope,path,()=>send(path,method,body));
    if(method!==undefined&&method.toUpperCase()!=='GET'){
      try{return await send(path,method,body);}finally{invalidateControllerReads(cacheScope);}
    }
    return send(path,method,body);
  };
  // A temporary block must not arrive after its durable release deadline.
  // Give the whole mutation (including re-login) its own bounded client;
  // release uses the original client and is never cancelled by this deadline.
  const blockClient=async(mac:string)=>{
    const bounded=new UnifiClient({controllerUrl:connection.baseUrl,username:connection.username||'',password:connection.credentials.password||'',site,
      requestSignal:AbortSignal.timeout(10000),rejectUnauthorized:connection.config.allowInsecure!==true,apiMode:'legacy',apiPrefix:connection.config.apiPrefix as string|undefined,version:connection.version});
    await bounded.login();return bounded.blockClient(mac);
  };
  return Object.assign(client,{siteRequest:preparedSiteRequest,blockClient,resetGuestWithPulse:(scope:import('./campaign-sessions').CampaignGuestSession,revoke:()=>Promise<void>,check:()=>Promise<void>)=>resetUniFiGuestWithPulse(client,scope,revoke,check),reconnectGuest:(scope:CampaignSessionScope,assertLease?:()=>Promise<void>)=>reconnectUniFiGuest(client,scope,assertLease),clearGuestCache:(scope:CampaignSessionScope,pending?:string[],assertLease?:()=>Promise<void>)=>clearUniFiGuestCache(client,scope,pending,assertLease)});
}
export function controllerRows(response: unknown): Record<string, unknown>[] {
  const rows = (response as { data?: unknown })?.data;
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object')) throw new CampaignHotspotError('Invalid controller response', 502);
  return rows;
}
export async function readHotspotWlans(client: UnifiClient): Promise<Wlan[]> {
  const rows = controllerRows(await client.siteRequest('rest/wlanconf'));
  if (rows.some(row => typeof row._id !== 'string' || !/^[a-zA-Z\d_-]{1,100}$/.test(row._id))) throw new CampaignHotspotError('Invalid controller WLAN identity', 502);
  return rows as Wlan[];
}
export async function hotspotPortalReady(client: UnifiClient): Promise<boolean> {
  const expected = process.env.UNIFI_PORTAL_SERVER;
  if (!expected) return false;
  const settings = controllerRows(await client.siteRequest('get/setting')).filter(row => row.key === 'guest_access');
  return settings.length === 1 && settings[0].portal_enabled === true && settings[0].auth === 'custom' && settings[0].custom_ip === expected;
}
/** Every portal, CAPPORT and worker call reloaded all campaigns with their published
 * layouts (~1 s per query in a 30-request burst). Share one load for 2 s; callers
 * passing an explicit time (tests, audits) always read fresh. */
const campaignsShareMs=()=>{const v=Number(process.env.UNIFI_CAMPAIGN_SHARE_MS);return Number.isInteger(v)&&v>=0&&v<=10000?v:2000;};
let sharedCampaigns:{at:number;value:Promise<Awaited<ReturnType<typeof loadEffectiveHotspotCampaigns>>>}|undefined;
registerSharedCacheReset(()=>{sharedCampaigns=undefined;});
export function effectiveHotspotCampaigns(now?: Date) {
  const window=campaignsShareMs();
  if(now||!window||!controllerReadCacheEnabled())return loadEffectiveHotspotCampaigns(now??new Date());
  if(sharedCampaigns&&Date.now()-sharedCampaigns.at<window)return sharedCampaigns.value;
  const entry={at:Date.now(),value:loadEffectiveHotspotCampaigns(new Date()).then(freezeShared)};
  sharedCampaigns=entry;
  entry.value.catch(()=>{if(sharedCampaigns===entry)sharedCampaigns=undefined;});
  return entry.value;
}
async function loadEffectiveHotspotCampaigns(now: Date) {
  const [campaigns,meetings]=await Promise.all([prisma.campaign.findMany({ where: { active: true, startTime: { lte: now }, endTime: { gt: now }, template: { publishedRevisionId: { not: null } } }, include: { template: { include: { publishedRevision: true } } } }),readEffectiveMeetingCampaigns(prisma,now)]);
  // SSIDs enforced by the MikroTik Hotspot gateway must never be adopted as UniFi guest WLANs.
  return withMeetingCampaigns(campaigns,meetings).filter(c=>!isGatewaySsid(c.ssid));
}
export function isUnifiPortalRequest(portalSessionId: unknown, site: string): boolean {
  return !!site || !!readPortalSessionId(portalSessionId)?.unifiSite;
}
/** Validate the live context before minting a signed session, and again before granting access. */
export async function inspectUnifiPortal(context: GuestContext,allowPending=false,followLocation=false) {
  if (process.env.CAMPAIGN_HOTSPOT_ENABLED !== 'true') throw new CampaignHotspotError('Campaign hotspot is disabled', 503);
  try {
    const connection = await resolveConnection('UNIFI'); // never accept request-selected connection/site credentials
    const client = hotspotClient(connection, context.unifiSite);
    const [wlans, clients, campaigns, ready] = await Promise.all([readHotspotWlans(client), client.siteRequest('stat/sta').then(controllerRows), effectiveHotspotCampaigns(), hotspotPortalReady(client)]);
    if (!ready) throw new CampaignHotspotError('UniFi external portal is not ready', 503);
    const matches = wlans.filter(wlan => (wlan.ssid || wlan.name)?.trim() === context.ssid.trim() && matchCampaign(wlan, wlans, campaigns, context.unifiSite, new Date(), configuredHotspotSites(connection)[0]));
    if (matches.length !== 1 || !(matches[0].is_guest === true || matches[0].isGuest === true)) throw new CampaignHotspotError('No effective open WLAN campaign');
    const ownershipKey = hotspotOwnershipKey(connection.id, context.unifiSite);
    const record = await prisma.systemSetting.findUnique({ where: { key: ownershipKey } });
    const ownership = parseHotspotOwnership(record?.value);
    if (record?.key !== ownershipKey || !ownership || ownership.connectionId !== connection.id || ownership.site !== context.unifiSite
      || !ownership.wlans.some(entry => entry.wlanId === matches[0]._id)) {
      throw new CampaignHotspotError('WLAN is not managed by campaign hotspot');
    }
    let liveVerified=true,resolvedApMac=context.apMac;try{
      // A saved popup is only a location hint. Resolve fresh radio evidence
      // before selecting the policy that the visitor will actually consent to.
      // Authorization keeps its separate comparison under the MAC lease.
      if(followLocation){
        const current=await readUnifiPortalAssociation(client,connection.id,context,matches[0]._id,clients,true,true);
        resolvedApMac=normalizeMac(current.ap_mac);
      }else if(allowPending){
        try{validGuestClient(context,clients,context.unifiSite);}
        catch(error){if(error instanceof GuestClientPendingError)throw error;await readUnifiPortalAssociation(client,connection.id,context,matches[0]._id,clients);}
      }else await readUnifiPortalAssociation(client,connection.id,context,matches[0]._id,clients);
    }catch(error){if(!allowPending||!(error instanceof GuestClientPendingError))throw error;liveVerified=false;}
    const campaign = matchCampaign(matches[0], wlans, campaigns, context.unifiSite, new Date(), configuredHotspotSites(connection)[0])!;
    return { client, campaign, wlan: matches[0], connectionId: connection.id,liveVerified,resolvedApMac };
  } catch (error) {
    if (error instanceof CampaignHotspotError) throw error;
    throw new CampaignHotspotError('UniFi controller unavailable', 502);
  }
}
export async function authorizeUnifiPortal(portalSessionId: unknown,consentAt?:number,beforeNative?:()=>Promise<void>): Promise<{ redirect: string }> {
 return withPortalAuthorizationTiming(async()=>{
  const signed = readPortalSessionId(portalSessionId);
  if (!signed?.unifiSite) throw new CampaignHotspotError('Signed UniFi portal session required');
  // The live association is rechecked under the MAC lease immediately before the grant.
  const { client, campaign, wlan, connectionId } = await measurePortalAuthorization('inspect',()=>inspectUnifiPortal(signed,true));
  if (campaign.id !== signed.campaignId) throw new CampaignHotspotError('The signed campaign is no longer effective');
  try {
    const scope={campaignId:campaign.id,connectionId,site:signed.unifiSite,wlanId:wlan._id,ssid:signed.ssid,mac:signed.mac,apMac:signed.apMac};
    let context:GuestContext=signed;
    let redirect=normalizeRedirectUrl((campaign as HotspotCampaign & {redirectUrl?:string}).redirectUrl)||resolvePortalFallbackUrl(process.env.NEXT_PUBLIC_APP_URL);
    await authorizeTimedGuest(scope,client,new Date(campaign.endTime),async(confirmOnAp)=>{
      const current=await readUnifiPortalAssociation(client,connectionId,context,wlan._id,undefined,confirmOnAp,true);
      const apMac=normalizeMac(current.ap_mac);
      if(apMac!==context.apMac){
        const nextContext={...signed,apMac};
        // Consent belongs to the published policy, not a particular radio. Follow
        // a verified roam only when every signed gate/reset field is identical.
        const runtime=await resolvePortalRuntime(prisma,{...nextContext,sessionId:signed.attendanceSessionId});
        const next=readPortalSessionId(runtime.portalSessionId);
        if(!next||runtime.attendanceAmbiguous||runtime.attendanceScopeExcluded||Object.keys({...signed,...next}).some(k=>k!=='apMac'&&signed[k as keyof typeof signed]!==next[k as keyof typeof next]))throw new GuestPortalChangedError(nextContext);
        context=nextContext;scope.apMac=apMac;
        console.info('[portal-association]',{outcome:'verified-roam',mac:signed.mac,from:signed.apMac,to:apMac});
      }
      return current;
    },false,signed.resetEpoch||'',undefined,consentAt,async()=>{
      // All callers (sync connect, legacy login and durable worker) share this
      // final eligibility check after AP/controller preparation, before the RPC.
      await beforeNative?.();
      const runtime=await resolvePortalRuntime(prisma,{...context,sessionId:signed.attendanceSessionId});
      const current=readPortalSessionId(runtime.portalSessionId);
      if(!current||runtime.attendanceAmbiguous||runtime.attendanceScopeExcluded||Object.keys({...signed,...current}).some(k=>k!=='apMac'&&signed[k as keyof typeof signed]!==current[k as keyof typeof current]))throw new GuestPortalChangedError(context);
      if(runtime.strictMeetingAttendanceRequired&&!runtime.isAlreadyRegistered&&!runtime.isGuest)throw new CampaignHotspotError('Hoàn tất điểm danh cuộc họp trước khi cấp Internet.',403);
      // A verified roam keeps the original signed consent/proof; only AP differs.
      if(hasPublishedGate(runtime.layout,'video_gate',runtime.device)&&!(await isVideoWatched(`${String(portalSessionId)}:${normalizeMac(signed.mac)}`)))throw new CampaignHotspotError('Published video is not complete',403);
    },async(session,check)=>{redirect=await assignCampaignSessionRedirect(session,(campaign as HotspotCampaign & {redirectPolicy?:unknown}).redirectPolicy,redirect,check);});
    return {redirect};
  } catch(error) {
    if(error instanceof CampaignHotspotError)throw error;
    throw new CampaignHotspotError('UniFi guest authorization failed',502);
  }
 });
}

/** Validate campaign targeting against the configured controller, without modifying a WLAN. */
export async function validateCampaignTarget(input: { ssid: unknown; unifiSite?: unknown; wlanConfId?: unknown }): Promise<{ ssid: string; unifiSite: string; wlanConfId: string | null }> {
  const ssid = typeof input.ssid === 'string' ? input.ssid.trim() : '';
  const site = typeof input.unifiSite === 'string' ? input.unifiSite.trim() : '';
  const wlanId = typeof input.wlanConfId === 'string' ? input.wlanConfId.trim() : '';
  if (!ssid || ssid.length > 128 || (input.unifiSite != null && typeof input.unifiSite !== 'string') || (site && !/^[a-zA-Z\d_-]{1,100}$/.test(site))
    || (input.wlanConfId != null && typeof input.wlanConfId !== 'string') || (wlanId && !/^[a-zA-Z\d_-]{1,100}$/.test(wlanId))) throw new CampaignHotspotError('Invalid campaign network target', 400);
  try {
    const connection = await resolveConnection('UNIFI');
    const effectiveSite = site || configuredHotspotSites(connection)[0];
    if (!configuredHotspotSites(connection).includes(effectiveSite)) throw new CampaignHotspotError('Unknown campaign UniFi site', 400);
    const wlans = await readHotspotWlans(hotspotClient(connection, effectiveSite));
    const matches = wlans.filter(wlan => (wlan.ssid || wlan.name)?.trim() === ssid && (!wlanId || wlan._id === wlanId));
    if (matches.length !== 1) throw new CampaignHotspotError('Campaign SSID/WLAN target is missing or ambiguous', 400);
    return { ssid, unifiSite: effectiveSite, wlanConfId: matches[0]._id };
  } catch (error) {
    if (error instanceof CampaignHotspotError) throw error;
    throw new CampaignHotspotError('Cannot validate campaign target: UniFi controller unavailable', 502);
  }
}
