import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({calls:[] as string[],login:vi.fn(async()=>({}))}));
vi.mock('@/lib/unifi',()=>({UnifiClient:class{login=m.login;async siteRequest(path:string,method='GET'){m.calls.push(`${method} ${path}`);return {data:[{path}]};}}}));
vi.mock('@/lib/prisma',()=>({prisma:{}}));
import {hotspotClient} from '@/lib/network/campaign-hotspot';
const connection:any={id:'conn',isDefault:true,baseUrl:'https://controller:8443',username:'u',credentials:{password:'p'},config:{site:'default'},version:'10'};
beforeEach(()=>{m.calls.length=0;});
afterEach(()=>vi.unstubAllEnvs());
it('shares configuration reads across portal requests but keeps station reads live',async()=>{
 const a=hotspotClient(connection,'default'),b=hotspotClient(connection,'default');
 await Promise.all([a.siteRequest('stat/device'),b.siteRequest('stat/device'),a.siteRequest('get/setting'),b.siteRequest('get/setting')]);
 await a.siteRequest('stat/sta');await b.siteRequest('stat/sta');
 expect(m.calls).toEqual(['GET stat/device','GET get/setting','GET stat/sta','GET stat/sta']);
});
it('invalidates cached configuration after a write through the site client',async()=>{
 const a=hotspotClient(connection,'default');
 await a.siteRequest('rest/wlanconf');
 await a.siteRequest('rest/wlanconf/w1','PUT',{enabled:true});
 await hotspotClient(connection,'default').siteRequest('rest/wlanconf');
 expect(m.calls).toEqual(['GET rest/wlanconf','PUT rest/wlanconf/w1','GET rest/wlanconf']);
});
it('can be disabled operationally',async()=>{
 vi.stubEnv('UNIFI_CONTROLLER_READ_CACHE','false');
 await hotspotClient(connection,'default').siteRequest('stat/device');await hotspotClient(connection,'default').siteRequest('stat/device');
 expect(m.calls).toEqual(['GET stat/device','GET stat/device']);
});
it('shares one effective-campaign load for a short window and reads fresh for explicit times',async()=>{
 vi.stubEnv('UNIFI_CAMPAIGN_SHARE_MS','2000');
 const {prisma}=await import('@/lib/prisma') as any;
 prisma.campaign={findMany:vi.fn(async()=>[{id:'c1',ssid:'Open',unifiSite:'default',active:true,template:{publishedRevision:{layoutJson:{elements:[]}}}}])};
 prisma.attendanceSession={findMany:vi.fn(async()=>[])};
 const {effectiveHotspotCampaigns}=await import('@/lib/network/campaign-hotspot');
 const [a,b]=await Promise.all([effectiveHotspotCampaigns(),effectiveHotspotCampaigns()]);
 expect(a).toBe(b);expect(prisma.campaign.findMany).toHaveBeenCalledTimes(1);
 expect(()=>{(a[0] as any).template.publishedRevision.layoutJson.elements.push('x');}).toThrow(TypeError);
 await effectiveHotspotCampaigns(new Date());expect(prisma.campaign.findMany).toHaveBeenCalledTimes(2);
 vi.stubEnv('UNIFI_CAMPAIGN_SHARE_MS','0');await effectiveHotspotCampaigns();expect(prisma.campaign.findMany).toHaveBeenCalledTimes(3);
});
