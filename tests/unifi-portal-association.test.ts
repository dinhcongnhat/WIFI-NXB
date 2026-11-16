import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({read:vi.fn(),hints:vi.fn()}));
vi.mock('@/lib/network/unifi-association-hints',()=>({readAssociationHints:m.hints}));
vi.mock('@/lib/network/ap-ssh',()=>({readManagedApSnapshot:m.read}));
import {readUnifiPortalAssociation,stationFromApSnapshot} from '@/lib/network/unifi-portal-association';
const context={mac:'aa:bb:cc:dd:ee:ff',apMac:'22:33:44:55:66:88',ssid:'Open',unifiSite:'s1'};
const station={mac:context.mac,authorized:false,ip:'192.168.0.100'};
const snapshot=()=>({mac:context.apMac,guestAuthorizedMacs:[context.mac],vap_table:[{id:'w1',essid:'Open',up:true,state:'RUN',sta_table:[{...station}]}]});
const controller=(stations:any[]=[])=>({siteRequest:async(path:string)=>({data:path==='stat/sta'?stations:path==='stat/device'?[{type:'uap',state:1,mac:context.apMac,ip:'192.168.0.80'}]:[{key:'mgmt',x_ssh_username:'admin',x_ssh_password:'secret'}]})});
beforeEach(()=>{vi.resetAllMocks();m.hints.mockResolvedValue([]);m.read.mockResolvedValue(snapshot());});
it('allows a busy but responsive AP 3.5 seconds to attest the station before consent completes',async()=>{
  m.read.mockImplementation((input:any)=>new Promise((resolve,reject)=>setTimeout(()=>input.deadlineMs>=3500?resolve(snapshot()):reject(Error('AP observation deadline exceeded')),Math.min(input.deadlineMs,3500))));
  await expect(readUnifiPortalAssociation(controller(),'conn',context,'w1',undefined,true,true)).resolves.toMatchObject({mac:context.mac,authorized:false});
},8000);
it('uses live AP evidence for the exact MAC and WLAN before controller association catches up',async()=>{
 const result=await readUnifiPortalAssociation(controller(),'conn',context,'w1');
 expect(result).toMatchObject({mac:context.mac,essid:'Open',ap_mac:context.apMac,wlanconf_id:'w1',is_wired:false,authorized:false});
});
it('reads authorization from the AP while the controller still reports unauthorized',async()=>{
 const dump=snapshot();dump.vap_table[0].sta_table[0].authorized=true;m.read.mockResolvedValue(dump);
 const result=await readUnifiPortalAssociation(controller([{...station,essid:'Open',ap_mac:context.apMac,is_wired:false}]),'conn',context,'w1');
 expect(result.authorized).toBe(true);
});
it('does not trust a bare successful grant or a MAC on a different WLAN, AP, or stopped radio',()=>{
 for(const alter of [(d:any)=>d.mac='22:33:44:55:66:99',(d:any)=>d.vap_table[0].id='other',(d:any)=>d.vap_table[0].essid='Password',(d:any)=>d.vap_table[0].up=false,(d:any)=>d.vap_table[0].sta_table=[]]){
  const d=snapshot();alter(d);expect(()=>stationFromApSnapshot(d,context,'w1')).toThrow();
 }
 const d=snapshot();d.vap_table.push(structuredClone(d.vap_table[0]));expect(()=>stationFromApSnapshot(d,context,'w1')).toThrow();
});
it('keeps absent clients pending when AP evidence is unavailable, and refuses definite controller mismatches',async()=>{
 m.read.mockRejectedValue(Error('offline'));await expect(readUnifiPortalAssociation(controller(),'conn',context,'w1')).rejects.toMatchObject({status:409});
 await expect(readUnifiPortalAssociation(controller([{...station,essid:'Password',ap_mac:context.apMac,is_wired:false}]),'conn',context,'w1')).rejects.toMatchObject({status:403});
});
it('refuses a different controller WLAN identity even when the SSID text matches',async()=>{
 await expect(readUnifiPortalAssociation(controller([{...station,essid:'Open',ap_mac:context.apMac,is_wired:false,wlanconf_id:'other'}]),'conn',context,'w1')).rejects.toMatchObject({status:403});
});
it('still verifies AP enforcement after a new grant even if the controller already says authorized',async()=>{
 const c=controller([{...station,essid:'Open',ap_mac:context.apMac,is_wired:false,authorized:true}]);
 expect((await readUnifiPortalAssociation(c,'conn',context,'w1',undefined,true)).authorized).toBe(false);
});
it('maps an AP-local radio id to the campaign WLAN through the exact controller BSSID',()=>{
 const d:any=snapshot();Object.assign(d.vap_table[0],{id:'3',bssid:'a6:f8:ff:10:63:6b'});
 const vaps=[{id:'3',wlanconf_id:'w1',bssid:'a6:f8:ff:10:63:6b',essid:'Open',is_guest:true}];
 expect(stationFromApSnapshot(d,context,'w1',vaps).wlanconf_id).toBe('w1');
 for(const change of [{wlanconf_id:'other'},{bssid:'a6:f8:ff:10:63:6c'},{is_guest:false}])expect(()=>stationFromApSnapshot(d,context,'w1',[{...vaps[0],...change}])).toThrow();
});
it('accepts a trailing-space SSID only with the same independently mapped WLAN and AP',()=>{
 const d=snapshot();d.vap_table[0].essid='Open ';expect(stationFromApSnapshot(d,context,'w1')).toMatchObject({wlanconf_id:'w1'});
 d.vap_table[0].id='other';expect(()=>stationFromApSnapshot(d,context,'w1')).toThrow();
});
it('uses the new AP for a same-WLAN roam while the controller still reports the old AP',async()=>{
 const rows=[{...station,essid:'Open',ap_mac:'22:33:44:55:66:77',wlanconf_id:'w1',is_wired:false,authorized:true}];
 expect(await readUnifiPortalAssociation(controller(rows),'conn',context,'w1')).toMatchObject({ap_mac:context.apMac,authorized:false});expect(m.read).toHaveBeenCalled();
});
it('keeps a same-WLAN roaming callback pending when new-AP evidence is unavailable',async()=>{
 m.read.mockRejectedValue(Error('SSH unavailable'));const rows=[{...station,essid:'Open',ap_mac:'22:33:44:55:66:77',wlanconf_id:'w1',is_wired:false,authorized:true}];
 await expect(readUnifiPortalAssociation(controller(rows),'conn',context,'w1')).rejects.toMatchObject({status:409});
});
it('does not turn a different-WLAN or wired mismatch into a roaming exception',async()=>{
 for(const patch of [{wlanconf_id:'other'},{is_wired:true},{essid:'Password'}])await expect(readUnifiPortalAssociation(controller([{...station,essid:'Open',ap_mac:'22:33:44:55:66:77',wlanconf_id:'w1',is_wired:false,...patch}]),'conn',context,'w1')).rejects.toMatchObject({status:403});
 expect(m.read).not.toHaveBeenCalled();
});
it('never substitutes controller authorization for required AP enforcement when AP SSH times out',async()=>{
 m.read.mockRejectedValue(Error('SSH timeout'));
 const c=controller([{...station,essid:'Open',ap_mac:context.apMac,is_wired:false,authorized:true}]);
 await expect(readUnifiPortalAssociation(c,'conn',context,'w1',undefined,true)).rejects.toMatchObject({status:409});
});
it('does not confirm Internet when the AP station flag is true but its forwarding allow-set lacks the MAC',async()=>{
 const d:any=snapshot();d.vap_table[0].sta_table[0].authorized=true;d.guestAuthorizedMacs=[];m.read.mockResolvedValue(d);
 const c=controller([{...station,essid:'Open',ap_mac:context.apMac,is_wired:false,authorized:true}]);
 expect((await readUnifiPortalAssociation(c,'conn',context,'w1',undefined,true)).authorized).toBe(false);
});
it('requires forwarding evidence when the caller asks to confirm AP authorization',async()=>{
 const d:any=snapshot();delete d.guestAuthorizedMacs;m.read.mockResolvedValue(d);
 await expect(readUnifiPortalAssociation(controller(),'conn',context,'w1',undefined,true)).rejects.toMatchObject({status:409});
});

// A popup may remain open while its client moves to another AP before consenting.
it('follows a freshly attested same-WLAN AP instead of polling a stale popup AP forever',async()=>{
 const next='22:33:44:55:66:77';const c=controller([{...station,essid:'Open',ap_mac:next,wlanconf_id:'w1',is_wired:false}]);
 const base=c.siteRequest;c.siteRequest=async path=>path==='stat/device'?{data:[{type:'uap',state:1,mac:context.apMac,ip:'192.168.0.80'},{type:'uap',state:1,mac:next,ip:'192.168.0.81'}]}:base(path);
 m.read.mockImplementation(async(input:any)=>{const d=snapshot();d.mac=input.apMac;if(input.apMac===context.apMac)d.vap_table[0].sta_table=[];return d;});
 const result=await readUnifiPortalAssociation(c,'conn',context,'w1',undefined,true,true);
 expect(result).toMatchObject({mac:context.mac,ap_mac:next,wlanconf_id:'w1',authorized:false});
 expect(m.read).toHaveBeenCalledWith(expect.objectContaining({apMac:next,stationMac:context.mac,requirePinned:true,deadlineMs:5000}));
});
it('does not follow an unverified, duplicate, wired or different-WLAN roaming hint',async()=>{
 for(const patch of [{is_wired:true},{essid:'Password'},{wlanconf_id:'other'}]){
  await expect(readUnifiPortalAssociation(controller([{...station,essid:'Open',ap_mac:'22:33:44:55:66:77',wlanconf_id:'w1',is_wired:false,...patch}]),'conn',context,'w1',undefined,true,true)).rejects.toMatchObject({status:403});
 }
 const row={...station,essid:'Open',ap_mac:context.apMac,wlanconf_id:'w1',is_wired:false};
 await expect(readUnifiPortalAssociation(controller([row,row]),'conn',context,'w1',undefined,true,true)).rejects.toMatchObject({status:403});
 expect(m.read).not.toHaveBeenCalled();
});

it('finds the real AP from fleet hints when Controller hides an unauthenticated client and the popup AP is historical',async()=>{
 const next='22:33:44:55:66:77';m.hints.mockResolvedValue([{mac:context.mac,apMac:next,ssid:'Open',wlanId:'w1',observedAt:Date.now()}]);
 const c=controller([]),base=c.siteRequest;c.siteRequest=async path=>path==='stat/device'?{data:[{type:'uap',state:1,mac:context.apMac,ip:'192.168.0.80'},{type:'uap',state:1,mac:next,ip:'192.168.0.81'}]}:base(path);
 m.read.mockImplementation(async(input:any)=>{const d=snapshot();d.mac=input.apMac;if(input.apMac!==next)d.vap_table[0].sta_table=[];return d;});
 expect(await readUnifiPortalAssociation(c,'conn',context,'w1',undefined,true,true)).toMatchObject({mac:context.mac,ap_mac:next,authorized:false});
 m.read.mockRejectedValue(Error('AP offline'));await expect(readUnifiPortalAssociation(c,'conn',context,'w1',undefined,true,true)).rejects.toMatchObject({status:409});
});
it('reconciles the same MAC on distinct bands of the same AP and WLAN using its shared forwarding membership',()=>{
 const dump:any=snapshot();Object.assign(dump.vap_table[0],{name:'wifi0ap5',bssid:'82:8a:20:f1:e9:0f'});
 dump.vap_table.push({...dump.vap_table[0],name:'wifi1ap6',bssid:'86:8a:20:f2:e9:0f',sta_table:[{...station,authorized:true}]});
 expect(stationFromApSnapshot(dump,context,'w1')).toMatchObject({mac:context.mac,ap_mac:context.apMac,ip:station.ip,authorized:true});
 dump.guestAuthorizedMacs=[];expect(stationFromApSnapshot(dump,context,'w1').authorized).toBe(false);
});
it.each(['ip','wlan','ssid','duplicate-bssid','duplicate-interface'])('refuses conflicting multiband association evidence: %s',kind=>{
 const dump:any=snapshot();Object.assign(dump.vap_table[0],{name:'wifi0ap5',bssid:'82:8a:20:f1:e9:0f'});
 const other={...dump.vap_table[0],name:'wifi1ap6',bssid:'86:8a:20:f2:e9:0f',sta_table:[{...station,authorized:true}]};dump.vap_table.push(other);
 if(kind==='ip')other.sta_table[0].ip='192.168.0.101';if(kind==='wlan')other.id='other';if(kind==='ssid')other.essid='Other';if(kind==='duplicate-bssid')other.bssid=dump.vap_table[0].bssid;if(kind==='duplicate-interface')other.name=dump.vap_table[0].name;
 expect(()=>stationFromApSnapshot(dump,context,'w1')).toThrow();
});
it('propagates only valid fresh AP traffic evidence after WLAN and source validation',()=>{
 const value=snapshot();Object.assign(value.vap_table[0].sta_table[0],{apRxBytes:1234,apTrafficObservedAt:Date.now()});
 expect(stationFromApSnapshot(value,context,'w1')).toMatchObject({apRxBytes:1234,apTrafficObservedAt:expect.any(Number)});
 Object.assign(value.vap_table[0].sta_table[0],{apTrafficObservedAt:1});expect(stationFromApSnapshot(value,context,'w1').apRxBytes).toBeUndefined();
});
it('resolves overlapping old and new radio rows using fresh repeated FDB plus pinned destination proof',async()=>{
 const next='22:33:44:55:66:77',c=controller([{...station,essid:'Open',ap_mac:next,wlanconf_id:'w1',is_wired:false}]),base=c.siteRequest;
 c.siteRequest=async path=>path==='stat/device'?{data:[{type:'uap',state:1,mac:context.apMac,ip:'192.168.0.80'},{type:'uap',state:1,mac:next,ip:'192.168.0.81'}]}:base(path);
 m.read.mockImplementation(async(input:any)=>({...snapshot(),mac:input.apMac}));
 const fdb=vi.fn().mockImplementation(async()=>({apMac:next,observedAt:Date.now()}));
 expect(await (readUnifiPortalAssociation as any)(c,'conn',context,'w1',undefined,true,true,fdb)).toMatchObject({ap_mac:next});
 expect(fdb).toHaveBeenCalledTimes(2);expect(m.read.mock.calls.filter(([input]:any)=>input.apMac===next)).toHaveLength(2);
 fdb.mockImplementation(async()=>({apMac:next,observedAt:1}));await expect((readUnifiPortalAssociation as any)(c,'conn',context,'w1',undefined,true,true,fdb)).rejects.toMatchObject({status:409});
});
it('uses direct-switch discovery for a new client missing from Controller and hints but never bypasses AP proof',async()=>{
 const next='22:33:44:55:66:77',c=controller([]),base=c.siteRequest;
 c.siteRequest=async path=>path==='stat/device'?{data:[{type:'uap',state:1,mac:context.apMac,ip:'192.168.0.80'},{type:'uap',state:1,mac:next,ip:'192.168.0.81'}]}:base(path);
 m.read.mockImplementation(async(input:any)=>({...snapshot(),mac:input.apMac,vap_table:input.apMac===next?snapshot().vap_table:[]}));
 const fdb=vi.fn().mockImplementation(async()=>({apMac:next,observedAt:Date.now()}));
 expect(await (readUnifiPortalAssociation as any)(c,'conn',context,'w1',undefined,true,true,fdb)).toMatchObject({ap_mac:next});
 m.read.mockRejectedValue(Error('host pin changed'));await expect((readUnifiPortalAssociation as any)(c,'conn',context,'w1',undefined,true,true,fdb)).rejects.toMatchObject({status:409});
});
it('keeps a moving attachment pending when FDB changes during the AP attestation',async()=>{
 const next='22:33:44:55:66:77',c=controller([{...station,essid:'Open',ap_mac:next,wlanconf_id:'w1',is_wired:false}]),base=c.siteRequest;
 c.siteRequest=async path=>path==='stat/device'?{data:[{type:'uap',state:1,mac:context.apMac,ip:'192.168.0.80'},{type:'uap',state:1,mac:next,ip:'192.168.0.81'}]}:base(path);
 m.read.mockImplementation(async(input:any)=>({...snapshot(),mac:input.apMac}));
 const fdb=vi.fn().mockResolvedValueOnce({apMac:next,observedAt:Date.now()}).mockResolvedValueOnce({apMac:context.apMac,observedAt:Date.now()});
 await expect(readUnifiPortalAssociation(c,'conn',context,'w1',undefined,true,true,fdb)).rejects.toMatchObject({status:409});
});
