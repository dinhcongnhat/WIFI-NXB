import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({sessions:vi.fn(),settings:vi.fn(),store:new Map<string,string>(),siteRequest:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{attendanceSession:{findMany:m.sessions}}}));
vi.mock('@/lib/redis',()=>({redis:{get:vi.fn(async(k:string)=>m.store.get(k)??null),mget:vi.fn(async(...k:string[])=>k.map(x=>m.store.get(x)??null)),set:vi.fn(async(k:string,v:string,...a:unknown[])=>{if(a.includes('NX')&&m.store.has(k))return null;m.store.set(k,v);return 'OK';})}}));
vi.mock('@/lib/attendance/meeting-settings',async o=>({...await o<any>(),readMeetingSettings:m.settings}));
vi.mock('@/lib/network/connections',()=>({resolveConnection:vi.fn(async()=>({id:'conn'}))}));
vi.mock('@/lib/network/campaign-hotspot',()=>({configuredHotspotSites:()=>['default'],controllerRows:(r:any)=>r.data,hotspotClient:()=>({siteRequest:m.siteRequest})}));
import {planRoomSteering,runMeetingApBalancerTick,resetMeetingApBalancerForTests,type RoomApLoad} from '@/lib/attendance/meeting-ap-balancer';
import {operatingClass5Ghz} from '@/lib/network/ap-ssh';
const sta=(i:number,signal:number,uptime=600)=>({mac:`aa:bb:cc:00:00:${String(i).padStart(2,'0')}`,signal,uptime});
const ap=(name:string,stations:ReturnType<typeof sta>[],channel:number):RoomApLoad=>({apMac:name==='T11-1'?'a4:f8:ff:32:c5:58':'a4:f8:ff:32:b4:b7',name,host:'192.168.0.2',vapName:'rai1',bssid:name==='T11-1'?'a6:f8:ff:12:c5:5a':'a6:f8:ff:12:b4:b9',channel,stations});
beforeEach(()=>{vi.stubEnv('APP_SERVER_MODE','backend');vi.stubEnv('CAMPAIGN_HOTSPOT_ENABLED','true');m.store.clear();resetMeetingApBalancerForTests();
 m.sessions.mockResolvedValue([{id:'s1',unifiSite:'default'}]);m.settings.mockResolvedValue({attendanceEnabled:true,manageRoomWifi:true});
 m.store.set('attendance:meeting-wifi:status',JSON.stringify({status:'active'}));
 m.siteRequest.mockResolvedValue({data:[{key:'mgmt',x_ssh_username:'u',x_ssh_password:'p'}]});});
afterEach(()=>vi.unstubAllEnvs());
it('invites the weakest settled clients from the crowded AP towards the lighter one',()=>{
 const heavy=ap('T11-2',[sta(1,-45),sta(2,-70),sta(3,-62),sta(4,-58),sta(5,-66),sta(6,-50),sta(7,-75,30),sta(8,-40),sta(9,-48),sta(10,-52)],44);
 const light=ap('T11-1',[sta(20,-50),sta(21,-55)],36);
 const plan=planRoomSteering([light,heavy],new Set());
 expect(plan?.from.name).toBe('T11-2');expect(plan?.to.name).toBe('T11-1');
 // diff 8 -> at most 3 per round; -75 is too new (30 s), -45/-40 sit next to T11-2.
 expect(plan?.macs).toEqual([sta(2,-70).mac,sta(5,-66).mac,sta(3,-62).mac]);
});
it('leaves a balanced or small room alone and never re-invites within the cooldown',()=>{
 expect(planRoomSteering([ap('T11-1',[sta(1,-60),sta(2,-60)],36),ap('T11-2',[sta(3,-60),sta(4,-60),sta(5,-60),sta(6,-60)],44)],new Set())).toBeNull();
 const heavy=ap('T11-2',Array.from({length:30},(_,i)=>sta(i,-60)),44),light=ap('T11-1',Array.from({length:25},(_,i)=>sta(40+i,-60)),36);
 expect(planRoomSteering([heavy,light],new Set())).toBeNull(); // 5 of 55 < 20%
 const crowded=ap('T11-2',[sta(1,-70),sta(2,-68),sta(3,-40),sta(4,-41),sta(5,-42),sta(6,-43)],44);
 expect(planRoomSteering([crowded,ap('T11-1',[],36)],new Set([sta(1,-70).mac,sta(2,-68).mac]))).toBeNull();
});
it('only runs for an active managed meeting and records a cooldown per invited client',async()=>{
 const heavy=ap('T11-2',[sta(1,-70),sta(2,-68),sta(3,-66),sta(4,-40),sta(5,-41),sta(6,-42),sta(7,-43),sta(8,-44)],44);
 const readLoads=vi.fn(async()=>[ap('T11-1',[],36),heavy]);const steer=vi.fn(async(_input:any)=>true);
 await runMeetingApBalancerTick({readLoads,steer});
 expect(steer).toHaveBeenCalledTimes(3);
 expect(steer.mock.calls[0][0]).toMatchObject({apMac:'a4:f8:ff:32:b4:b7',vapName:'rai1',mac:sta(1,-70).mac,target:{bssid:'a6:f8:ff:12:c5:5a',channel:36}});
 expect(m.store.has('meeting-balancer:steered:'+sta(1,-70).mac)).toBe(true);
 steer.mockClear();await runMeetingApBalancerTick({readLoads,steer});expect(steer).not.toHaveBeenCalled();
 m.store.set('attendance:meeting-wifi:status',JSON.stringify({status:'applying'}));readLoads.mockClear();
 await runMeetingApBalancerTick({readLoads,steer});expect(readLoads).not.toHaveBeenCalled();
 m.store.set('attendance:meeting-wifi:status',JSON.stringify({status:'active'}));m.settings.mockResolvedValue({attendanceEnabled:true,manageRoomWifi:false});
 await runMeetingApBalancerTick({readLoads,steer});expect(readLoads).not.toHaveBeenCalled();
 vi.stubEnv('MEETING_AP_BALANCER_ENABLED','false');m.settings.mockResolvedValue({attendanceEnabled:true,manageRoomWifi:true});
 await runMeetingApBalancerTick({readLoads,steer});expect(readLoads).not.toHaveBeenCalled();
});
it('uses the correct 5 GHz operating class for the target channel',()=>{
 expect([36,44,48,52,64,100,144,149,165].map(operatingClass5Ghz)).toEqual([115,115,115,118,118,121,121,124,124]);
});
