import {beforeEach,it,expect,vi} from 'vitest';
import {ensureCampaignPortal} from '@/lib/network/campaign-portal-setup';
const campaign={id:'c1',ssid:'MARKETING',wlanConfId:'w1',unifiSite:'default',active:true,startTime:new Date('2026-11-01'),endTime:new Date('2026-12-01'),template:{publishedRevision:{id:'r1'}}};
const wlan={_id:'w1',name:'MARKETING',enabled:true,security:'open',is_guest:true};
let settings:any,client:any,lease:any;
const setup=(wlans:any[]=[wlan],campaigns:any[]=[campaign])=>ensureCampaignPortal({client,site:'default',defaultSite:'default',wlans,campaigns,owned:[],now:new Date('2026-11-02'),assertLease:lease});
beforeEach(()=>{process.env.UNIFI_PORTAL_SERVER='192.168.1.253';process.env.NEXT_PUBLIC_APP_URL='https://wifi.nxbctqg.net';settings={key:'guest_access',auth:'none',portal_enabled:true,allowed_subnet_1:'203.0.113.4/32',redirect_url:'keep'};lease=vi.fn(async()=>{});client={siteRequest:vi.fn(async(path:string,method:string,patch:any)=>{if(method==='POST'){Object.assign(settings,patch);return{meta:{rc:'ok'}};}return{data:[{...settings}]};})};});
it('provisions external portal for a published campaign and adopts its existing guest flag',async()=>{
 expect(await setup()).toMatchObject({ready:true,adoptGuestWlans:['w1']});expect(settings).toMatchObject({auth:'custom',custom_ip:'192.168.1.253',portal_enabled:true,redirect_url:'keep',allowed_subnet_1:'203.0.113.4/32',allowed_subnet_2:'192.168.1.253/32',allowed_subnet_3:'wifi.nxbctqg.net'});
 const writes=client.siteRequest.mock.calls.filter((c:any)=>c[1]==='POST');expect(writes).toHaveLength(1);expect(writes[0][0]).toBe('set/setting/guest_access');expect(writes[0][2]).not.toHaveProperty('redirect_url');
 client.siteRequest.mockClear();await setup();expect(client.siteRequest.mock.calls.filter((c:any)=>c[1]==='POST')).toHaveLength(0);
});
it('does not replace a different external portal or affect unrelated guest SSIDs',async()=>{
 expect(await setup([wlan,{...wlan,_id:'other',name:'Other'}])).toMatchObject({ready:false});expect(client.siteRequest.mock.calls.filter((c:any)=>c[1]==='POST')).toHaveLength(0);
 settings.auth='custom';settings.custom_ip='192.168.0.99';expect(await setup()).toMatchObject({ready:false});expect(client.siteRequest.mock.calls.filter((c:any)=>c[1]==='POST')).toHaveLength(0);
});
it('does not provision WPA, draft, expired or inactive campaigns',async()=>{
 for(const c of [{...campaign,active:false},{...campaign,endTime:new Date('2026-11-01')},{...campaign,template:null}])expect(await setup([wlan],[c])).toMatchObject({ready:false});
 expect(await setup([{...wlan,security:'wpapsk'}])).toMatchObject({ready:false});expect(client.siteRequest).not.toHaveBeenCalled();
});
it('requires the lease and verifies controller readback before declaring readiness',async()=>{
 lease.mockRejectedValueOnce(Error('lost'));await expect(setup()).rejects.toThrow('lost');expect(client.siteRequest.mock.calls.filter((c:any)=>c[1]==='POST')).toHaveLength(0);
 client.siteRequest.mockImplementation(async(_p:string,method:string)=>method==='POST'?{meta:{rc:'ok'}}:{data:[{key:'guest_access',auth:'none'}]});await expect(setup()).rejects.toThrow();
});
it('keeps captive detection on HTTP without impersonating arbitrary HTTPS websites',async()=>{
 settings.auth='custom';settings.custom_ip='192.168.1.253';settings.redirect_https=true;settings.redirect_to_https=true;
 expect(await setup()).toMatchObject({ready:true});
 expect(settings.redirect_https).toBe(false);expect(settings.redirect_to_https).toBe(false);expect(process.env.NEXT_PUBLIC_APP_URL).toBe('https://wifi.nxbctqg.net');
 const patch=client.siteRequest.mock.calls.find((c:any)=>c[1]==='POST')[2];expect(patch).toMatchObject({redirect_https:false,redirect_to_https:false});
 client.siteRequest.mockClear();await setup();expect(client.siteRequest.mock.calls.filter((c:any)=>c[1]==='POST')).toHaveLength(0);
});
