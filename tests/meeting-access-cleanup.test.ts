import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({rows:new Map<string,any>(),meeting:vi.fn(),set:vi.fn(),eval:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{systemSetting:{findUnique:async({where}:any)=>m.rows.get(where.key)||null,findMany:async()=>Array.from(m.rows,([key,row])=>({key,...row})),upsert:async({where,update}:any)=>m.rows.set(where.key,{value:update.value})},attendanceSession:{findUnique:m.meeting}}}));
vi.mock('@/lib/redis',()=>({redis:{set:m.set,eval:m.eval}}));
import {sessionKey} from '@/lib/network/campaign-sessions';
import {runMeetingAccessCleanupTick} from '@/lib/attendance/meeting-access-cleanup';
const now=Date.parse('2026-11-11T07:00:00Z');
const scope={version:1 as const,state:'active' as const,campaignId:'meeting_session',connectionId:'conn',site:'default',wlanId:'w',ssid:'WIFI PHÒNG HỌP',mac:'aa:bb:cc:dd:ee:ff',apMac:'22:33:44:55:66:77',authorizedAt:now-60000,expiresAt:now+60000,authorizationResetEpoch:'consent-epoch'};
let client:any;
let grants:any[];
beforeEach(async()=>{vi.resetAllMocks();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);m.rows.clear();m.rows.set(sessionKey(scope),{value:structuredClone(scope)});m.set.mockResolvedValue('OK');m.eval.mockResolvedValue(1);m.meeting.mockResolvedValue({id:'session',status:'ENDED',endTime:new Date(now),unifiSite:'default'});grants=[{mac:scope.mac,expired:false,end:(now+60000)/1000}];client={unauthorizeGuest:vi.fn(async(mac:string)=>{grants=grants.filter(g=>g.mac!==mac);return true;}),authorizeGuest:vi.fn(),kickClient:vi.fn(),blockClient:vi.fn(),unblockClient:vi.fn(),resetGuestWithPulse:vi.fn(),clearGuestCache:vi.fn(async()=>[]),siteRequest:vi.fn(async()=>({data:grants}))};});
afterEach(()=>vi.useRealTimers());
const run=()=>runMeetingAccessCleanupTick({connectionId:'conn',site:'default',client,endedMeetingIds:['session']});
it('revokes only its ended meeting native grant and preserves consent after readback',async()=>{expect(await run()).toEqual({pending:0,revoked:1,failed:0});expect(m.rows.get(sessionKey(scope)).value).toMatchObject({...scope,state:'revoked',expiresAt:0,revokedAt:now});expect(client.unauthorizeGuest).toHaveBeenCalledWith(scope.mac);expect(client.kickClient).not.toHaveBeenCalled();expect(client.blockClient).not.toHaveBeenCalled();expect(client.unblockClient).not.toHaveBeenCalled();expect(client.resetGuestWithPulse).not.toHaveBeenCalled();expect(client.authorizeGuest).not.toHaveBeenCalled();});
it('preserves a newer daily campaign already owning the same site MAC key',async()=>{m.rows.set(sessionKey(scope),{value:{...scope,campaignId:'daily',wlanId:'dailyWlan',ssid:'Daily'}});expect(await run()).toEqual({pending:0,revoked:0,failed:0});expect(client.unauthorizeGuest).not.toHaveBeenCalled();expect(m.rows.get(sessionKey(scope)).value.campaignId).toBe('daily');});
it.each([{campaignId:'daily'},{authorizedAt:now},{authorizationResetEpoch:'new'},{wlanId:'new'}])('rereads and preserves a superseding generation before revocation: %j',async patch=>{m.eval.mockImplementationOnce(async()=>{m.rows.set(sessionKey(scope),{value:{...scope,...patch}});return 1;});await run();expect(client.unauthorizeGuest).not.toHaveBeenCalled();expect(m.rows.get(sessionKey(scope)).value).toMatchObject(patch);});
it('does not revoke a meeting still active according to DB',async()=>{m.meeting.mockResolvedValue({status:'ACTIVE',endTime:new Date(now+60000),unifiSite:'default'});expect(await run()).toEqual({pending:1,revoked:0,failed:0});expect(client.unauthorizeGuest).not.toHaveBeenCalled();});
it('can clean an elapsed finite meeting before its status transition',async()=>{m.meeting.mockResolvedValue({status:'ACTIVE',endTime:new Date(now-1),unifiSite:'default'});expect(await run()).toMatchObject({revoked:1,pending:0});});
it('reconciles timeout after native success without repeating revocation',async()=>{client.unauthorizeGuest.mockImplementation(async()=>{grants=[];throw Error('timeout');});expect(await run()).toEqual({pending:0,revoked:1,failed:0});expect(await run()).toMatchObject({pending:0,revoked:0});expect(client.unauthorizeGuest).toHaveBeenCalledTimes(1);});
it('keeps cleanup pending when timeout did not revoke the actual grant',async()=>{client.unauthorizeGuest.mockRejectedValue(Error('timeout'));expect(await run()).toMatchObject({pending:1,revoked:0});expect(m.rows.get(sessionKey(scope)).value.state).toBe('active');});
it('does not repeat a revoke after success when readback failed in a prior tick',async()=>{client.siteRequest.mockResolvedValueOnce({data:grants}).mockRejectedValueOnce(Error('readback timeout')).mockImplementation(async()=>({data:grants}));expect(await run()).toEqual({pending:1,revoked:0,failed:1});expect(await run()).toEqual({pending:0,revoked:1,failed:0});expect(client.unauthorizeGuest).toHaveBeenCalledTimes(1);});
it('preserves an administrator block while removing only its native guest grant',async()=>{const adminState={blocked:true};client.unblockClient.mockImplementation(async()=>{adminState.blocked=false;});await run();expect(adminState.blocked).toBe(true);expect(client.unblockClient).not.toHaveBeenCalled();expect(client.blockClient).not.toHaveBeenCalled();});
it('never saves revoked state without valid native readback',async()=>{client.siteRequest.mockResolvedValue({data:[{mac:scope.mac}]});expect(await run()).toMatchObject({pending:1,revoked:0,failed:1});expect(m.rows.get(sessionKey(scope)).value.state).toBe('active');});
it('limits native mutations to four and eventually clears the entire meeting queue',async()=>{for(let i=0;i<9;i++){const s={...scope,mac:`aa:bb:cc:dd:ee:0${i}`};m.rows.set(sessionKey(s),{value:s});grants.push({mac:s.mac,expired:false});}const first=await run();expect(first).toEqual({pending:6,revoked:4,failed:0});expect(client.unauthorizeGuest).toHaveBeenCalledTimes(4);await run();expect(await run()).toEqual({pending:0,revoked:2,failed:0});});
it('keeps retrying remaining MACs fairly when one native grant refuses revocation',async()=>{for(let i=0;i<5;i++){const s={...scope,mac:`aa:bb:cc:dd:ee:0${i}`};m.rows.set(sessionKey(s),{value:s});grants.push({mac:s.mac,expired:false});}client.unauthorizeGuest.mockImplementation(async(mac:string)=>{if(mac.endsWith('00'))return false;grants=grants.filter(g=>g.mac!==mac);return true;});await run();await run();expect(await run()).toMatchObject({pending:1});expect(Array.from(m.rows.values()).filter(r=>r.value.state==='revoked')).toHaveLength(5);});
it('F-8952fbf06e: purges the room APs, every AP advertising the meeting SSID, the grant AP and the AP the client roamed to',async()=>{
 const devices=[
  {type:'uap',mac:'AA:00:00:00:00:01',vap_table:[{essid:'WIFI PHÒNG HỌP',is_guest:true}]},
  {type:'uap',mac:'aa:00:00:00:00:02',vap_table:[{essid:'NXBST-2026',is_guest:true}]},
 ];
 const stations=[{mac:scope.mac,ap_mac:'aa:00:00:00:00:03'}];
 client.siteRequest.mockImplementation(async(path:string)=>({data:path==='stat/device'?devices:path==='stat/sta'?stations:grants}));
 expect(await run()).toMatchObject({revoked:1});
 const pending=client.clearGuestCache.mock.calls[0][1] as string[];
 expect(pending).toEqual(expect.arrayContaining(['a4:f8:ff:32:b4:b7',scope.apMac,'aa:00:00:00:00:01','aa:00:00:00:00:03']));
 expect(pending).not.toContain('aa:00:00:00:00:02');
});
