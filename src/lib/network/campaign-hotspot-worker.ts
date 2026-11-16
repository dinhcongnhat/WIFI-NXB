import {campaignDestinationHosts} from './portal-walled-garden-destinations';
import {syncCampaignDestinationWalledGarden,DESTINATION_DOMAINS_PREFIX} from './portal-walled-garden-destination-sync';
import {ensureCampaignPortal} from './campaign-portal-setup';
import {syncPortalWalledGarden} from './portal-walled-garden-sync';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { resolveConnection } from './connections';
import { configuredHotspotSites, effectiveHotspotCampaigns, hotspotClient, hotspotPortalReady, readHotspotWlans } from './campaign-hotspot';
import { hotspotOwnershipKey, parseHotspotOwnership, reconcileGuestPolicy, prepareMeetingGuestWlans } from './campaign-hotspot-policy';

const OWNERSHIP_PREFIX = 'campaignHotspot:owned:';
const LOCK_KEY = 'campaign-hotspot:lock';
export const CAMPAIGN_HOTSPOT_STATUS_KEY = 'campaign-hotspot:status';
const LEASE_MS = 60000;
const RENEW_LEASE = "if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('pexpire',KEYS[1],ARGV[2]) else return 0 end";
const RELEASE_LEASE = "if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end";
/** All controller writes occur inside a Redis lease and are restricted to owned is_guest fields, explicit portal IPs, and exact campaign destination hostnames. */
export async function runCampaignHotspotTick(): Promise<{siteReady:Record<string,boolean>;destinationReady:Record<string,boolean>}|undefined> {
  if (process.env.CAMPAIGN_HOTSPOT_ENABLED !== 'true' || process.env.APP_SERVER_MODE !== 'backend') return;
  const owner = randomUUID();
  let lease = false;
  let renewal: ReturnType<typeof setInterval> | undefined;
  let lostLease = false;
  const assertLease = async () => {
    if (lostLease || Number(await redis.eval(RENEW_LEASE, 1, LOCK_KEY, owner, LEASE_MS)) !== 1) {
      lostLease = true; throw new Error('Campaign hotspot lease lost');
    }
  };
  const heartbeat = async (status: string, extra: Record<string, unknown> = {}) => {
    await assertLease();
    await redis.set(CAMPAIGN_HOTSPOT_STATUS_KEY, JSON.stringify({ enabled: true, status, lastRunAt: new Date().toISOString(), ...extra }), 'EX', 120);
  };
  try {
    lease = (await redis.set(LOCK_KEY, owner, 'PX', LEASE_MS, 'NX')) === 'OK';
    if (!lease) return;
    renewal = setInterval(() => { void assertLease().catch(() => { lostLease = true; }); }, 15000);
    renewal.unref?.();
    const [campaigns, records, destinationRecords] = await Promise.all([
      effectiveHotspotCampaigns(), prisma.systemSetting.findMany({ where: { key: { startsWith: OWNERSHIP_PREFIX } } }),
      prisma.systemSetting.findMany({where:{key:{startsWith:DESTINATION_DOMAINS_PREFIX}}}),
    ]);
    const states = records.map(record => {
      const state = parseHotspotOwnership(record.value);
      if (!state) throw new Error('Invalid campaign hotspot ownership state');
      return { key: record.key, state };
    });
    const pendingDestinations=destinationRecords.filter(r=>Array.isArray((r.value as {entries?:unknown})?.entries)&&((r.value as {entries:unknown[]}).entries.length>0));
    const owned = states.filter(record => record.state.wlans.length > 0);
    if (!campaigns.length && !owned.length && !pendingDestinations.length) { await heartbeat('idle', { campaigns: 0, ownedWlans: 0 }); return; }
    const connection = await resolveConnection('UNIFI');
    const sites = configuredHotspotSites(connection);
    let blockedOwnership = 0;
    for (const record of owned) {
      if (record.state.connectionId !== connection.id || !sites.includes(record.state.site)) blockedOwnership++;
    }
    const siteReady:Record<string,boolean>={};
    let managedSites = 0;
    let ambiguousWlans = 0;
    let unreadySites = 0;
    let portalDnsFailures = 0;
    let portalSetupFailures = 0;
    let destinationSyncFailures=0;
    const destinationReady:Record<string,boolean>={};
    for (const site of sites) {
      const key = hotspotOwnershipKey(connection.id, site);
      const record = states.find(item => item.key === key);
      if (record && (record.state.connectionId !== connection.id || record.state.site !== site)) throw new Error('Ownership identity mismatch');
      const relevant = campaigns.filter(campaign => (campaign.unifiSite || sites[0]) === site);
      const hasDestinationCleanup=pendingDestinations.some(r=>r.key===key.replace(OWNERSHIP_PREFIX,DESTINATION_DOMAINS_PREFIX));
      if (!relevant.length && !record?.state.wlans.length&&!hasDestinationCleanup) continue;
      const client = hotspotClient(connection, site);
      const readPolicyWlans=async()=>prepareMeetingGuestWlans(await readHotspotWlans(client),relevant,site,new Date(),sites[0]);
      let portalReady = await hotspotPortalReady(client);
      let adoptGuestWlans:string[]=[];
      if(relevant.length)try{
        const setup=await ensureCampaignPortal({client,site,defaultSite:sites[0],wlans:await readPolicyWlans(),campaigns:relevant,owned:record?.state.wlans||[],now:new Date(),assertLease});
        portalReady=setup.ready;adoptGuestWlans=setup.adoptGuestWlans;
      }catch{portalReady=false;portalSetupFailures++;}
      if (!portalReady) unreadySites++;
      if(portalReady)try{await syncPortalWalledGarden(key,client,assertLease);}catch{portalDnsFailures++;portalReady=false;}
      // Keep the gate closed until the independent meeting worker has restored room broadcast.
      const roomOwnership=await prisma.systemSetting.findUnique({where:{key:`attendance:meeting-wifi:owned:${connection.id}:${site}`}});
      const retainGuestWlanIds=roomOwnership?(await readHotspotWlans(client)).filter(w=>String(w.name??w.ssid??'').trim()==='WIFI PHÒNG HỌP').map(w=>w._id):[];
      let reconciledOwned=record?.state.wlans||[];
      const result = await reconcileGuestPolicy({
        site, defaultSite: sites[0], campaigns: relevant, owned: record?.state.wlans || [], now: new Date(), portalReady, assertLease, adoptGuestWlans, retainGuestWlanIds,
        read: readPolicyWlans,
        save: async wlans => {
          const value: Prisma.InputJsonValue = { version: 1, connectionId: connection.id, site, wlans: wlans.map(item => ({ ...item })) };
          await prisma.systemSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
          reconciledOwned=wlans;
        },
        write: async (id, isGuest) => {
          const response = await client.siteRequest(`rest/wlanconf/${id}`, 'PUT', { is_guest: isGuest });
          if (response?.meta?.rc !== 'ok') throw new Error('Controller refused guest policy update');
        },
      });
      siteReady[site]=portalReady&&result.ambiguousWlans===0;
      try{
        const excluded=[connection.baseUrl,process.env.NEXT_PUBLIC_APP_URL,process.env.UNIFI_CONTROLLER_URL,process.env.UNIFI_PORTAL_SERVER].filter(Boolean).flatMap(raw=>{try{return [new URL(raw!.includes('://')?raw!:'https://'+raw).hostname];}catch{return [];}});
        const hosts=campaignDestinationHosts(relevant,await readPolicyWlans(),reconciledOwned,site,new Date(),sites[0],excluded);
        await syncCampaignDestinationWalledGarden(key,client,hosts,assertLease,excluded);destinationReady[site]=true;
      }catch{destinationSyncFailures++;destinationReady[site]=false;}

      ambiguousWlans += result.ambiguousWlans;
      managedSites++;
    }
    await heartbeat(blockedOwnership || ambiguousWlans || unreadySites || portalDnsFailures || portalSetupFailures || destinationSyncFailures ? 'needs-attention' : 'healthy', { campaigns: campaigns.length, managedSites, blockedOwnership, ambiguousWlans, unreadySites, portalDnsFailures, portalSetupFailures, destinationSyncFailures, destinationReady, siteReady });
    return {siteReady,destinationReady};
  } catch {
    // Do not leak controller credentials or URLs into public worker status. Ownership remains retryable.
    if (lease && !lostLease) await heartbeat('error', { error: 'Campaign hotspot reconciliation failed; retry scheduled' }).catch(() => {});
  } finally {
    if (renewal) clearInterval(renewal);
    if (lease) await redis.eval(RELEASE_LEASE, 1, LOCK_KEY, owner).catch(() => {});
  }
}
const globalWorker = globalThis as unknown as { campaignHotspotWorker?: ReturnType<typeof setInterval> };
export function startCampaignHotspotWorker(intervalMs = 15000): void {
  if (process.env.CAMPAIGN_HOTSPOT_ENABLED !== 'true' || process.env.APP_SERVER_MODE !== 'backend' || globalWorker.campaignHotspotWorker) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try { await runCampaignHotspotTick(); } finally { running = false; }
  };
  globalWorker.campaignHotspotWorker = setInterval(() => { void tick(); }, intervalMs);
  globalWorker.campaignHotspotWorker.unref?.();
  void tick();
}
