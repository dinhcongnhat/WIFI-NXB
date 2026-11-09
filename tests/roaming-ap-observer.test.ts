import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({read:vi.fn(),publish:vi.fn()}));
vi.mock('@/lib/network/unifi-association-hints',()=>({publishAssociationHints:m.publish}));
vi.mock('@/lib/network/ap-ssh',()=>({readManagedApRoamingStations:m.read}));
import {observeRoamingAps,mergeRoamingObservations} from '@/lib/network/roaming-ap-observer';
const mac='aa:bb:cc:dd:ee:ff',ap='22:33:44:55:66:88';
const row=()=>({mac,ap_mac:ap,essid:'Open',wlanconf_id:'w1',is_wired:false,is_guest:true,apControlVerified:true});
const request=vi.fn();const client={siteRequest:request};
beforeEach(()=>{vi.resetAllMocks();delete process.env.UNIFI_ROAMING_OBSERVER_APS;m.read.mockResolvedValue([row()]);request.mockImplementation(async path=>({data:path==='stat/device'?[{type:'uap',state:1,mac:ap,ip:'192.168.0.17',vap_table:[]}]:[{key:'mgmt',x_ssh_username:'admin',x_ssh_password:'secret'}]}));});
it('makes no requests when the pilot is disabled',async()=>{expect(await observeRoamingAps(client,'c','s')).toEqual({stations:[],read:0,failed:0});expect(request).not.toHaveBeenCalled()});
it('reads only the configured adopted AP and requires an existing SSH pin',async()=>{process.env.UNIFI_ROAMING_OBSERVER_APS=ap;expect(await observeRoamingAps(client,'c','s')).toMatchObject({read:1,failed:0,stations:[row()]});expect(m.read).toHaveBeenCalledWith(expect.objectContaining({apMac:ap,host:'192.168.0.17',requirePinned:true}))});
it.each(['bad;host','22:33:44:55:66:01,22:33:44:55:66:02,22:33:44:55:66:03,22:33:44:55:66:04,22:33:44:55:66:05'])('refuses malformed or excessive pilot scopes without SSH',async value=>{process.env.UNIFI_ROAMING_OBSERVER_APS=value;expect((await observeRoamingAps(client,'c','s')).failed).toBe(1);expect(m.read).not.toHaveBeenCalled()});
it('keeps a native snapshot timeout as failure instead of inventing stations',async()=>{process.env.UNIFI_ROAMING_OBSERVER_APS=ap;m.read.mockRejectedValue(Error('timeout'));expect(await observeRoamingAps(client,'c','s')).toEqual({stations:[],read:0,failed:1})});
it('does not connect to an offline or unrecognized AP',async()=>{process.env.UNIFI_ROAMING_OBSERVER_APS='22:33:44:55:66:99';expect((await observeRoamingAps(client,'c','s')).failed).toBe(1);expect(m.read).not.toHaveBeenCalled()});
it('never promotes an unverified observation, even when no Controller entry exists',()=>{expect(mergeRoamingObservations([],[{...row(),apControlVerified:false}])).toEqual([])});
it('refuses cross-WLAN and wired overrides',()=>{for(const p of [{is_wired:true},{essid:'Other'},{wlanconf_id:'other'},{is_guest:false}]){const reported={...row(),...p};expect(mergeRoamingObservations([reported],[row()])).toEqual([reported])}});
it('uses an unambiguous attested arrival when Controller still reports the source AP',()=>{expect(mergeRoamingObservations([{...row(),ap_mac:'22:33:44:55:66:77'}],[row()])).toEqual([row()])});
it('rejects simultaneous associated reports on two APs',()=>{expect(mergeRoamingObservations([row()],[row(),{...row(),ap_mac:'22:33:44:55:66:77'}])).toEqual([])});
it('discovers arrivals across an explicitly enabled fleet with bounded SSH concurrency',async()=>{
 process.env.UNIFI_ROAMING_OBSERVER_APS='all';
 const devices=Array.from({length:20},(_,i)=>({type:'uap',state:1,mac:`22:33:44:55:66:${i.toString(16).padStart(2,'0')}`,ip:`192.168.0.${i+10}`,vap_table:[{is_guest:true}]}));
 request.mockImplementation(async path=>({data:path==='stat/device'?[...devices,{...devices[0],mac:'22:33:44:55:67:01',state:2},{...devices[0],mac:'22:33:44:55:67:02',type:'usw'},{...devices[0],mac:'22:33:44:55:67:03',vap_table:[{is_guest:false}]}]:[{key:'mgmt',x_ssh_username:'admin',x_ssh_password:'secret'}]}));
 let active=0,maximum=0;m.read.mockImplementation(async input=>{active++;maximum=Math.max(maximum,active);await new Promise(resolve=>setTimeout(resolve,1));active--;return [{...row(),ap_mac:input.apMac}]});
 const result=await observeRoamingAps(client,'c','s');expect(result).toMatchObject({read:20,failed:0});expect(result.stations).toHaveLength(20);expect(maximum).toBeLessThanOrEqual(8);
 expect(m.read).toHaveBeenCalledWith(expect.objectContaining({requirePinned:true,deadlineMs:6000}));
});
it('rejects an oversized fleet before opening any SSH sessions',async()=>{
 process.env.UNIFI_ROAMING_OBSERVER_APS='all';request.mockImplementation(async path=>({data:path==='stat/device'?Array.from({length:97},(_,i)=>({type:'uap',state:1,mac:`22:33:44:55:66:${i.toString(16).padStart(2,'0')}`,vap_table:[{is_guest:true}]})):[{key:'mgmt'}]}));
 expect(await observeRoamingAps(client,'c','s')).toMatchObject({read:0,failed:1,stations:[]});expect(m.read).not.toHaveBeenCalled();
});
it('continues observing other fleet APs after one fails without manufacturing evidence',async()=>{
 process.env.UNIFI_ROAMING_OBSERVER_APS='all';request.mockImplementation(async path=>({data:path==='stat/device'?[{type:'uap',state:1,mac:ap,vap_table:[{is_guest:true}]},{type:'uap',state:1,mac:'22:33:44:55:66:99',vap_table:[{is_guest:true}]}]:[{key:'mgmt'}]}));
 m.read.mockRejectedValueOnce(Error('timeout')).mockResolvedValueOnce([row()]);expect(await observeRoamingAps(client,'c','s')).toEqual({read:1,failed:1,stations:[row()]});
});

it('publishes AP hints gathered by the existing fleet read, including clients not in Controller or the audited station subset',async()=>{
 process.env.UNIFI_ROAMING_OBSERVER_APS=ap;
 const hint={mac,apMac:ap,wlanId:'w1',ssid:'Open',observedAt:Date.now(),uptime:0};
 m.read.mockImplementation(async input=>{input.collectAssociationHints([hint]);return [];});
 expect(await observeRoamingAps(client,'c','s')).toMatchObject({read:1,failed:0});expect(m.publish).toHaveBeenCalledWith('c','s',[hint]);
});
