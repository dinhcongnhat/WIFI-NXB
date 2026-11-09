import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({read:vi.fn(),disconnect:vi.fn(),purge:vi.fn()}));vi.mock('@/lib/network/ap-ssh',()=>({readManagedApSnapshot:m.read,disconnectApGuest:m.disconnect,purgeApGuestMac:m.purge}));
import {reconnectUniFiGuest} from '@/lib/network/unifi-guest-reconnect';
const scope={connectionId:'conn',campaignId:'c1',site:'s1',wlanId:'w1',ssid:'Open',mac:'aa:bb:cc:dd:ee:ff',apMac:'22:33:44:55:66:88'};
const dump=(uptime?:number,ssid='Open')=>({mac:scope.apMac,vap_table:[{id:'w1',essid:ssid,up:true,state:'RUN',sta_table:uptime===undefined?[]:[{mac:scope.mac,authorized:false,uptime}]}]});
let client:any;
beforeEach(()=>{vi.resetAllMocks();client={kickClient:vi.fn().mockResolvedValue(true),siteRequest:vi.fn(async(path:string)=>({data:path==='stat/device'?[{type:'uap',mac:scope.apMac,ip:'192.168.0.80',state:1,vap_table:[{id:'w1',essid:'Open',is_guest:true}]}]:[{key:'mgmt',x_ssh_username:'u',x_ssh_password:'p'}]}))};});
it('verifies physical departure after kicking even when controller station telemetry is missing',async()=>{
 m.read.mockResolvedValueOnce(dump(100)).mockResolvedValueOnce(dump());expect(await reconnectUniFiGuest(client,scope)).toBe('reconnected');expect(client.kickClient).toHaveBeenCalledWith(scope.mac);
});
it('accepts a fresh association after an immediate reconnect rather than requiring the device to stay disconnected',async()=>{
 m.read.mockResolvedValueOnce(dump(100)).mockResolvedValueOnce(dump(0));expect(await reconnectUniFiGuest(client,scope)).toBe('reconnected');
});
it('never kicks a missing device or a device that moved to another SSID',async()=>{
 m.read.mockResolvedValueOnce(dump());expect(await reconnectUniFiGuest(client,scope)).toBe('offline');expect(client.kickClient).not.toHaveBeenCalled();
 m.read.mockResolvedValueOnce(dump(100,'Password'));expect(await reconnectUniFiGuest(client,scope)).toBe('skipped');expect(client.kickClient).not.toHaveBeenCalled();
});
it('does not report an acknowledged command as successful when AP uptime never resets',async()=>{
 m.read.mockResolvedValue(dump(100));await expect(reconnectUniFiGuest(client,scope,undefined,async()=>{})).rejects.toMatchObject({status:502});expect(client.kickClient).toHaveBeenCalledTimes(1);
});
it('honors the lease and refuses ambiguous or unverified AP evidence',async()=>{
 m.read.mockResolvedValueOnce(dump(100));await expect(reconnectUniFiGuest(client,scope,async()=>{throw Error('lease lost')})).rejects.toThrow('lease lost');expect(client.kickClient).not.toHaveBeenCalled();
 const d=dump(100);d.vap_table.push(d.vap_table[0]);m.read.mockResolvedValueOnce(d);await expect(reconnectUniFiGuest(client,scope)).rejects.toThrow();expect(client.kickClient).not.toHaveBeenCalled();
});
it('resets a device on a real AP-local VAP id rather than silently skipping the WLAN',async()=>{
 const v={id:'3',wlanconf_id:'w1',bssid:'a6:f8:ff:10:63:6b',essid:'Open',is_guest:true};
 client.siteRequest.mockImplementation(async(path:string)=>({data:path==='stat/device'?[{type:'uap',mac:scope.apMac,ip:'192.168.0.80',state:1,vap_table:[v]}]:[{key:'mgmt',x_ssh_username:'u',x_ssh_password:'p'}]}));
 const d:any=dump(100);Object.assign(d.vap_table[0],{id:'3',bssid:v.bssid});const after=structuredClone(d);after.vap_table[0].sta_table=[];
 m.read.mockResolvedValueOnce(d).mockResolvedValueOnce(after);
 expect(await reconnectUniFiGuest(client,scope)).toBe('reconnected');expect(client.kickClient).toHaveBeenCalledTimes(1);
});
it.each([undefined,0])('uses a scoped AP fallback only for UnknownStation and verifies departure or fresh uptime %s',async uptime=>{
 const check=vi.fn().mockResolvedValue(undefined);client.kickClient.mockRejectedValue(Error('api.err.UnknownStation'));m.disconnect.mockResolvedValue('disconnected');
 m.read.mockResolvedValueOnce(dump(100)).mockResolvedValueOnce(dump(uptime));
 expect(await reconnectUniFiGuest(client,scope,check,async()=>{})).toBe('reconnected');
 expect(m.disconnect).toHaveBeenCalledTimes(1);expect(m.disconnect).toHaveBeenCalledWith({connectionId:'conn',site:'s1',apMac:scope.apMac,host:'192.168.0.80',username:'u',password:'p',mac:scope.mac,wlanId:'w1',ssid:'Open',controllerVaps:[{id:'w1',essid:'Open',is_guest:true}],assertLease:check});
});
it.each(['offline','skipped'])('handles fresh AP fallback evidence %s without requiring another snapshot',async state=>{
 client.kickClient.mockRejectedValue(Error('api.err.UnknownStation'));m.disconnect.mockResolvedValue(state);m.read.mockResolvedValueOnce(dump(100));
 expect(await reconnectUniFiGuest(client,scope)).toBe(state==='offline'?'reconnected':'skipped');expect(m.read).toHaveBeenCalledTimes(1);
});
it('does not report UnknownStation or AP command acknowledgement as a completed disconnect',async()=>{
 client.kickClient.mockRejectedValue(Error('api.err.UnknownStation'));m.disconnect.mockResolvedValue('disconnected');m.read.mockResolvedValue(dump(100));
 await expect(reconnectUniFiGuest(client,scope,undefined,async()=>{})).rejects.toMatchObject({status:502});expect(m.disconnect).toHaveBeenCalledTimes(1);
});
it.each(['controller timeout','api.err.Other','prefix api.err.UnknownStation','api.err.UnknownStation suffix'])('does not use the native fallback for %s',async message=>{
 const error=Error(message);client.kickClient.mockRejectedValue(error);m.read.mockResolvedValueOnce(dump(100));
 await expect(reconnectUniFiGuest(client,scope)).rejects.toBe(error);expect(m.disconnect).not.toHaveBeenCalled();expect(m.read).toHaveBeenCalledTimes(1);
});
it('does not use the native fallback for a refused controller command',async()=>{
 client.kickClient.mockResolvedValue(false);m.read.mockResolvedValueOnce(dump(100));
 await expect(reconnectUniFiGuest(client,scope)).rejects.toMatchObject({status:502});expect(m.disconnect).not.toHaveBeenCalled();
});
it('checks the lease after UnknownStation before any fallback read or mutation',async()=>{
 let lost=false;const check=async()=>{if(lost)throw Error('lease lost');};
 client.kickClient.mockImplementation(async()=>{lost=true;throw Error('api.err.UnknownStation');});m.read.mockResolvedValueOnce(dump(100));
 await expect(reconnectUniFiGuest(client,scope,check)).rejects.toThrow('lease lost');expect(m.disconnect).not.toHaveBeenCalled();expect(m.read).toHaveBeenCalledTimes(1);
});
it('propagates native fallback failures without treating UnknownStation as success',async()=>{
 const error=Error('AP rejected deauthentication');client.kickClient.mockRejectedValue(Error('api.err.UnknownStation'));m.disconnect.mockRejectedValue(error);m.read.mockResolvedValueOnce(dump(100));
 await expect(reconnectUniFiGuest(client,scope)).rejects.toBe(error);expect(m.read).toHaveBeenCalledTimes(1);
});
it('reconnects a revoked MAC even when the AP station flag lags its empty forwarding set',async()=>{
 const before:any=dump(100);before.vap_table[0].sta_table[0].authorized=true;before.guestAuthorizedMacs=[];
 const after:any=dump();after.guestAuthorizedMacs=[];
 m.read.mockResolvedValueOnce(before).mockResolvedValueOnce(after);
 expect(await reconnectUniFiGuest(client,scope,undefined,async()=>{})).toBe('reconnected');expect(client.kickClient).toHaveBeenCalledWith(scope.mac);
});
it('locates a recently expired guest on another owned AP, clears only that MAC and verifies reconnect',async()=>{
 const next='22:33:44:55:66:99',original=client.siteRequest.getMockImplementation();
 client.siteRequest.mockImplementation(async(path:string)=>{const r=await original(path);if(path==='stat/device')r.data.push({...r.data[0],mac:next,ip:'192.168.0.81'});return r;});
 const current:any=dump(100);current.mac=next;current.vap_table[0].sta_table[0].authorized=true;current.guestAuthorizedMacs=[scope.mac];
 const cleared=structuredClone(current);cleared.guestAuthorizedMacs=[];const left=structuredClone(cleared);left.vap_table[0].sta_table=[];
 m.read.mockResolvedValueOnce(dump()).mockResolvedValueOnce(current).mockResolvedValueOnce(cleared).mockResolvedValueOnce(left);
 expect(await reconnectUniFiGuest(client,{...scope,resetQueuedAt:Date.now()} as any,undefined,async()=>{})).toBe('reconnected');
 expect(m.purge).toHaveBeenCalledWith(expect.objectContaining({apMac:next,mac:scope.mac}));expect(client.kickClient).toHaveBeenCalledWith(scope.mac);
});
it('does not scan the fleet for an old offline reset record',async()=>{
 m.read.mockResolvedValue(dump());
 expect(await reconnectUniFiGuest(client,{...scope,resetQueuedAt:Date.now()-180000} as any)).toBe('offline');
 expect(m.read).toHaveBeenCalledTimes(1);expect(m.purge).not.toHaveBeenCalled();expect(client.kickClient).not.toHaveBeenCalled();
});
it.each(['foreign-wlan','duplicate','unreadable'])('never mutates after unsafe AP discovery: %s',async kind=>{
 const original=client.siteRequest.getMockImplementation();const next='22:33:44:55:66:99';
 client.siteRequest.mockImplementation(async(path:string)=>{const r=await original(path);if(path==='stat/device')r.data.push({...r.data[0],mac:next,ip:'192.168.0.81'});return r;});
 const d:any=dump(100);d.mac=next;if(kind==='foreign-wlan')d.vap_table[0].essid='Other';if(kind==='duplicate')d.vap_table.push(structuredClone(d.vap_table[0]));
 m.read.mockResolvedValueOnce(dump());if(kind==='unreadable')m.read.mockRejectedValueOnce(Error('SSH unavailable'));else m.read.mockResolvedValueOnce(d);
 const call=reconnectUniFiGuest(client,{...scope,resetQueuedAt:Date.now()} as any,undefined,async()=>{});
 if(kind==='foreign-wlan')expect(await call).toBe('skipped');else await expect(call).rejects.toThrow();
 expect(m.purge).not.toHaveBeenCalled();expect(client.kickClient).not.toHaveBeenCalled();
});
it('allows a fleet discovery taking more than twelve seconds under load while retaining a thirty second deadline',async()=>{
 const original=client.siteRequest.getMockImplementation(),base=Date.now();let clock=base,reads=0;
 client.siteRequest.mockImplementation(async(path:string)=>{const r=await original(path);if(path==='stat/device')for(let i=0;i<7;i++)r.data.push({...r.data[0],mac:`22:33:44:55:77:0${i}`,ip:`192.168.0.${90+i}`});return r;});
 m.read.mockImplementation(async(input:any)=>{reads++;const d:any=dump();d.mac=input.apMac;if(reads===7)clock=base+14000;return d;});
 const time=vi.spyOn(Date,'now').mockImplementation(()=>clock);
 try{expect(await reconnectUniFiGuest(client,{...scope,resetQueuedAt:base})).toBe('offline');expect(m.read).toHaveBeenCalledTimes(8);}finally{time.mockRestore();}
});
it('uses the durable pulse after AP proof rather than an instantaneous kick',async()=>{
 process.env.UNIFI_PORTAL_RESET_PULSE_AFTER='2026-11-06T00:00:00Z';
 const p=await import('@/lib/network/unifi-guest-pulse');const pulse=vi.spyOn(p,'pulseUniFiGuest').mockResolvedValue(true);const completed=vi.spyOn(p,'readCompletedGuestPulse').mockResolvedValue(null);
 client.blockClient=vi.fn();client.unblockClient=vi.fn();m.read.mockResolvedValueOnce(dump(100)).mockResolvedValueOnce(dump());
 try{expect(await reconnectUniFiGuest(client,{...scope,expiresAt:Date.now()-1})).toBe('reconnected');expect(pulse).toHaveBeenCalled();expect(client.kickClient).not.toHaveBeenCalled();}finally{pulse.mockRestore();completed.mockRestore();delete process.env.UNIFI_PORTAL_RESET_PULSE_AFTER;}
});
it('recognizes a delayed retry from the persisted original association rather than comparing two new uptimes',async()=>{
 process.env.UNIFI_PORTAL_RESET_PULSE_AFTER='2026-11-06T00:00:00Z';const p=await import('@/lib/network/unifi-guest-pulse');const completed=vi.spyOn(p,'readCompletedGuestPulse').mockResolvedValue({association:{apMac:scope.apMac,uptime:1000,observedAt:Date.now()-60000}});
 client.blockClient=vi.fn();client.unblockClient=vi.fn();m.read.mockResolvedValue(dump(20));
 try{expect(await reconnectUniFiGuest(client,{...scope,expiresAt:Date.now()-1},undefined,async()=>{})).toBe('reconnected');expect(client.kickClient).not.toHaveBeenCalled();expect(client.blockClient).not.toHaveBeenCalled();}finally{completed.mockRestore();delete process.env.UNIFI_PORTAL_RESET_PULSE_AFTER;}
});
it('keeps an unchanged original association pending without blocking it repeatedly',async()=>{
 process.env.UNIFI_PORTAL_RESET_PULSE_AFTER='2026-11-06T00:00:00Z';const p=await import('@/lib/network/unifi-guest-pulse');const completed=vi.spyOn(p,'readCompletedGuestPulse').mockResolvedValue({association:{apMac:scope.apMac,uptime:100,observedAt:Date.now()-30000}});
 client.blockClient=vi.fn();client.unblockClient=vi.fn();m.read.mockResolvedValue(dump(130));
 try{await expect(reconnectUniFiGuest(client,{...scope,expiresAt:Date.now()-1},undefined,async()=>{})).rejects.toThrow();expect(client.kickClient).not.toHaveBeenCalled();expect(client.blockClient).not.toHaveBeenCalled();}finally{completed.mockRestore();delete process.env.UNIFI_PORTAL_RESET_PULSE_AFTER;}
});
it('takes AP identity proof before invoking native revocation inside the disconnect window',async()=>{
 process.env.UNIFI_PORTAL_RESET_ATOMIC_MACS=scope.mac;
 process.env.UNIFI_PORTAL_RESET_PULSE_AFTER='2026-11-06T00:00:00Z';const p=await import('@/lib/network/unifi-guest-pulse');const completed=vi.spyOn(p,'readCompletedGuestPulse').mockResolvedValue(null);let inside=false,revoked=false;
 const pulse=vi.spyOn(p,'pulseUniFiGuest').mockImplementation(async(_client,_scope,_check,_wait,options)=>{inside=true;await options!.whileBlocked!();inside=false;return true;});
 client.blockClient=vi.fn();client.unblockClient=vi.fn();m.read.mockResolvedValue(dump(100));
 const {resetUniFiGuestWithPulse}=await import('@/lib/network/unifi-guest-reconnect');
 try{await resetUniFiGuestWithPulse(client,{...scope,expiresAt:Date.now()-1} as any,async()=>{expect(inside).toBe(true);revoked=true;},async()=>{});expect(revoked).toBe(true);expect(pulse).toHaveBeenCalledWith(expect.anything(),expect.anything(),expect.anything(),undefined,expect.objectContaining({holdMs:10000,association:expect.objectContaining({apMac:scope.apMac,uptime:100})}));}finally{completed.mockRestore();pulse.mockRestore();delete process.env.UNIFI_PORTAL_RESET_PULSE_AFTER;delete process.env.UNIFI_PORTAL_RESET_ATOMIC_MACS;}
});

it('does not kick an offline-at-reset guest returning at 13:02 with fresh AP association and revoked forwarding',async()=>{
 const now=Date.parse('2026-11-08T06:02:00Z'),boundary=Date.parse('2026-11-08T06:00:00Z');const clock=vi.spyOn(Date,'now').mockReturnValue(now);
 const d:any=dump(10);d.guestAuthorizedMacs=[];m.read.mockResolvedValue(d);
 try{expect(await reconnectUniFiGuest(client,{...scope,expiresAt:0,resetQueuedAt:boundary,resetBoundaryAt:boundary} as any)).toBe('reconnected');expect(client.kickClient).not.toHaveBeenCalled();expect(m.disconnect).not.toHaveBeenCalled();}finally{clock.mockRestore();}
});
it('keeps the old reset eligible for a pulse even though its expiry intent uses zero',async()=>{
 const {guestPulseEligible}=await import('@/lib/network/unifi-guest-pulse');process.env.UNIFI_PORTAL_RESET_PULSE_AFTER='2026-11-06T00:00:00Z';
 try{expect(guestPulseEligible({...scope,expiresAt:0,resetQueuedAt:Date.now()-120000})).toBe(true);}finally{delete process.env.UNIFI_PORTAL_RESET_PULSE_AFTER;}
});
it('revokes old rights but never pulses a verified post-boundary association during late reset reconciliation',async()=>{
 const now=Date.parse('2026-11-08T06:02:00Z'),boundary=Date.parse('2026-11-08T06:00:00Z'),clock=vi.spyOn(Date,'now').mockReturnValue(now);
 process.env.UNIFI_PORTAL_RESET_ATOMIC_MACS='*';process.env.UNIFI_PORTAL_RESET_PULSE_AFTER='2026-11-06T00:00:00Z';
 const p=await import('@/lib/network/unifi-guest-pulse'),pulse=vi.spyOn(p,'pulseUniFiGuest').mockResolvedValue(true),completed=vi.spyOn(p,'readCompletedGuestPulse').mockResolvedValue(null);
 client.blockClient=vi.fn();client.unblockClient=vi.fn();const d:any=dump(10);d.guestAuthorizedMacs=[scope.mac];m.read.mockResolvedValue(d);const revoke=vi.fn();
 const {resetUniFiGuestWithPulse}=await import('@/lib/network/unifi-guest-reconnect');
 try{await resetUniFiGuestWithPulse(client,{...scope,expiresAt:boundary,resetQueuedAt:now-1000,resetBoundaryAt:boundary} as any,revoke,async()=>{});expect(revoke).toHaveBeenCalledTimes(1);expect(pulse).not.toHaveBeenCalled();}finally{clock.mockRestore();pulse.mockRestore();completed.mockRestore();delete process.env.UNIFI_PORTAL_RESET_ATOMIC_MACS;delete process.env.UNIFI_PORTAL_RESET_PULSE_AFTER;}
});
it.each([undefined,130,NaN])('does not infer a new post-reset association from missing, old, or invalid uptime %s',async uptime=>{
 const now=Date.parse('2026-11-08T06:02:00Z'),boundary=now-120000,clock=vi.spyOn(Date,'now').mockReturnValue(now);
 const d:any=dump(100);d.vap_table[0].sta_table[0].uptime=uptime;d.guestAuthorizedMacs=[];m.read.mockResolvedValueOnce(d).mockResolvedValueOnce(dump());
 try{expect(await reconnectUniFiGuest(client,{...scope,expiresAt:0,resetBoundaryAt:boundary} as any)).toBe('reconnected');expect(client.kickClient).toHaveBeenCalledTimes(1);}finally{clock.mockRestore();}
});
it('requires forwarding-set proof and a retained MAC lease before treating a returning guest as already reconnected',async()=>{
 const now=Date.parse('2026-11-08T06:02:00Z'),boundary=now-120000,clock=vi.spyOn(Date,'now').mockReturnValue(now);
 try{m.read.mockResolvedValueOnce(dump(10)).mockResolvedValueOnce(dump());expect(await reconnectUniFiGuest(client,{...scope,expiresAt:0,resetBoundaryAt:boundary} as any)).toBe('reconnected');expect(client.kickClient).toHaveBeenCalledTimes(1);
  client.kickClient.mockClear();const d:any=dump(10);d.guestAuthorizedMacs=[];m.read.mockResolvedValue(d);
  await expect(reconnectUniFiGuest(client,{...scope,expiresAt:0,resetBoundaryAt:boundary} as any,async()=>{throw Error('lease lost')})).rejects.toThrow('lease lost');expect(client.kickClient).not.toHaveBeenCalled();
 }finally{clock.mockRestore();}
});
it.each(['2026-11-08T06:00:00Z','2026-11-08T17:59:00Z'])('recognizes a fresh returning association after either daily reset boundary %s',async stamp=>{
 const boundary=Date.parse(stamp),clock=vi.spyOn(Date,'now').mockReturnValue(boundary+120000),d:any=dump(5);d.guestAuthorizedMacs=[];m.read.mockResolvedValue(d);
 try{expect(await reconnectUniFiGuest(client,{...scope,expiresAt:0,resetQueuedAt:boundary+90000,resetBoundaryAt:boundary} as any)).toBe('reconnected');expect(client.kickClient).not.toHaveBeenCalled();}finally{clock.mockRestore();}
});
it('still pulses an old continuously connected association at the scheduled zero-expiry reset',async()=>{
 const boundary=Date.parse('2026-11-08T06:00:00Z'),clock=vi.spyOn(Date,'now').mockReturnValue(boundary+120000);
 process.env.UNIFI_PORTAL_RESET_PULSE_AFTER='2026-11-06T00:00:00Z';const p=await import('@/lib/network/unifi-guest-pulse'),pulse=vi.spyOn(p,'pulseUniFiGuest').mockResolvedValue(true),completed=vi.spyOn(p,'readCompletedGuestPulse').mockResolvedValue(null);
 const d:any=dump(7200);d.guestAuthorizedMacs=[];client.blockClient=vi.fn();client.unblockClient=vi.fn();m.read.mockResolvedValueOnce(d).mockResolvedValueOnce(dump());
 try{expect(await reconnectUniFiGuest(client,{...scope,expiresAt:0,resetQueuedAt:boundary+1000,resetBoundaryAt:boundary} as any,undefined,async()=>{})).toBe('reconnected');expect(pulse).toHaveBeenCalledWith(expect.anything(),expect.anything(),expect.anything(),expect.anything(),expect.objectContaining({holdMs:10000}));expect(client.kickClient).not.toHaveBeenCalled();}finally{pulse.mockRestore();completed.mockRestore();clock.mockRestore();delete process.env.UNIFI_PORTAL_RESET_PULSE_AFTER;}
});
function dualBand(uptime:number){
 const d:any=dump(7200);d.guestAuthorizedMacs=[];Object.assign(d.vap_table[0],{name:'wifi0ap5',bssid:'82:8a:20:f1:e9:0f'});
 d.vap_table.push({...d.vap_table[0],name:'wifi1ap6',bssid:'86:8a:20:f2:e9:0f',sta_table:[{...d.vap_table[0].sta_table[0],uptime}]});return d;
}
it('recognizes a post-reset arrival on a second band of the same AP without kicking its new login',async()=>{
 const now=Date.now(),d=dualBand(10);m.read.mockResolvedValue(d);
 expect(await reconnectUniFiGuest(client,{...scope,expiresAt:0,resetBoundaryAt:now-120000} as any)).toBe('reconnected');expect(client.kickClient).not.toHaveBeenCalled();
});
it('uses the same validated multiband identity and latest association when queuing an atomic reset',async()=>{
 process.env.UNIFI_PORTAL_RESET_ATOMIC_MACS='*';process.env.UNIFI_PORTAL_RESET_PULSE_AFTER='2026-11-06T00:00:00Z';
 const p=await import('@/lib/network/unifi-guest-pulse'),completed=vi.spyOn(p,'readCompletedGuestPulse').mockResolvedValue(null),pulse=vi.spyOn(p,'pulseUniFiGuest').mockImplementation(async(_c,_s,_ch,_w,o)=>{await o!.whileBlocked!();return true;});
 client.blockClient=vi.fn();client.unblockClient=vi.fn();m.read.mockResolvedValue(dualBand(7000));const revoke=vi.fn();
 try{const {resetUniFiGuestWithPulse}=await import('@/lib/network/unifi-guest-reconnect');await resetUniFiGuestWithPulse(client,{...scope,expiresAt:Date.now()-1} as any,revoke,async()=>{});expect(revoke).toHaveBeenCalledTimes(1);expect(pulse).toHaveBeenCalledWith(expect.anything(),expect.anything(),expect.anything(),undefined,expect.objectContaining({holdMs:10000,association:expect.objectContaining({uptime:7000})}));}
 finally{completed.mockRestore();pulse.mockRestore();delete process.env.UNIFI_PORTAL_RESET_ATOMIC_MACS;delete process.env.UNIFI_PORTAL_RESET_PULSE_AFTER;}
});
