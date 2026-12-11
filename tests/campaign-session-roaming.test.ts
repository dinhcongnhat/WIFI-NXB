import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({admission:vi.fn(),rows:new Map<string,any>(),set:vi.fn(),eval:vi.fn(),save:vi.fn(),attendanceSession:{findUnique:vi.fn()},attendanceRegistration:{findFirst:vi.fn()}}));
vi.mock('@/lib/prisma',()=>({prisma:{systemSetting:{findUnique:async({where}:any)=>m.rows.get(where.key)||null,upsert:m.save},attendanceSession:m.attendanceSession,attendanceRegistration:m.attendanceRegistration}}));
vi.mock('@/lib/redis',()=>({redis:{set:m.set,eval:m.eval}}));
vi.mock('@/lib/attendance/meeting-admission',()=>({assertManagedMeetingAdmission:m.admission}));
import {resumeTimedGuest} from '@/lib/network/campaign-session-roaming';
import {sessionKey} from '@/lib/network/campaign-sessions';
import {campaignResetKey} from '@/lib/network/campaign-reset-policy';
import {sessionPolicyKey} from '@/lib/network/campaign-session-policy';
const now=Date.parse('2026-11-04T04:00:00Z');
const scope={campaignId:'campaign',connectionId:'conn',site:'default',wlanId:'wlan',ssid:'Office',mac:'aa:bb:cc:dd:ee:ff',apMac:'22:33:44:55:66:88'};
const original={...scope,apMac:'22:33:44:55:66:77',version:1 as const,state:'active' as const,authorizedAt:now-30*60000,expiresAt:now+25*60000};
let live:any,client:any,read:any;
beforeEach(()=>{vi.stubEnv('UNIFI_WORK_RESET_AFTERNOON_UTC_MINUTE','360');vi.resetAllMocks();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(now);m.rows.clear();m.set.mockResolvedValue('OK');m.eval.mockResolvedValue(1);m.rows.set(sessionKey(scope),{value:structuredClone(original)});m.save.mockImplementation(async({where,create,update}:any)=>{const row={key:where.key,value:structuredClone(m.rows.has(where.key)?update.value:create.value)};m.rows.set(where.key,row);return row;});live={mac:scope.mac,ap_mac:scope.apMac,essid:scope.ssid,wlanconf_id:scope.wlanId,is_wired:false,authorized:false};client={authorizeGuest:vi.fn(async()=>{live.authorized=true;return true;}),unauthorizeGuest:vi.fn(async()=>true),kickClient:vi.fn(async()=>true),siteRequest:vi.fn(async()=>({data:[]}))};read=vi.fn(async()=>({...live}));});
afterEach(()=>vi.useRealTimers());
const resume=()=>resumeTimedGuest(scope,client,new Date(now+86400000),read);
it('restores the same authenticated MAC on another AP without renewing its original expiry',async()=>{expect(await resume()).toBe('authorized');expect(client.authorizeGuest).toHaveBeenCalledWith(scope.mac,24,scope.apMac);const s=m.rows.get(sessionKey(scope)).value;expect(s.authorizedAt).toBe(original.authorizedAt);expect(s.expiresAt).toBe(original.expiresAt);expect(s.apMac).toBe(scope.apMac);expect(s.state).toBe('active');expect(client.kickClient).not.toHaveBeenCalled();});
it('revokes a stale managed-meeting grant when the device has not completed attendance',async()=>{
 const meetingId='6eff6959-5ad8-49b7-b214-bdf8edfae438';
 const meetingScope={...scope,campaignId:`meeting_${meetingId}`,ssid:'WIFI PHÒNG HỌP'};
 m.rows.set(sessionKey(meetingScope),{value:{...original,...meetingScope}});
 m.rows.set(`attendance:meeting:${meetingId}`,{value:{version:1,attendanceEnabled:true,manageRoomWifi:true}});
 Object.assign(live,{essid:meetingScope.ssid,wlanconf_id:meetingScope.wlanId});
 m.attendanceRegistration.findFirst.mockResolvedValue(null);

 expect(await resumeTimedGuest(meetingScope,client,new Date(now+86400000),read)).toBe('ineligible');
 expect(client.unauthorizeGuest).toHaveBeenCalledWith(scope.mac);
 expect(client.authorizeGuest).not.toHaveBeenCalled();
});
it('F-0ddc88d133: a registered meeting device is not re-authorized on a non-target AP or after the meeting',async()=>{
 const meetingId='6eff6959-5ad8-49b7-b214-bdf8edfae438';
 const meetingScope={...scope,campaignId:`meeting_${meetingId}`,ssid:'WIFI PHÒNG HỌP'};
 m.rows.set(sessionKey(meetingScope),{value:{...original,...meetingScope}});
 m.rows.set(`attendance:meeting:${meetingId}`,{value:{version:1,attendanceEnabled:true,manageRoomWifi:true}});
 Object.assign(live,{essid:meetingScope.ssid,wlanconf_id:meetingScope.wlanId});
 m.attendanceRegistration.findFirst.mockResolvedValue({status:'PRESENT'});
 m.admission.mockRejectedValue(Object.assign(Error('not a target AP'),{status:403}));
 expect(await resumeTimedGuest(meetingScope,client,new Date(now+86400000),read)).toBe('ineligible');
 expect(client.authorizeGuest).not.toHaveBeenCalled();
 expect(m.admission).toHaveBeenCalledWith(expect.objectContaining({campaignId:meetingScope.campaignId,apMac:scope.apMac,mac:scope.mac}));
 m.admission.mockResolvedValue(true);
 expect(await resumeTimedGuest(meetingScope,client,new Date(now+86400000),read)).toBe('authorized');
});
it('updates the last AP without a new grant when fresh AP evidence is already authorized',async()=>{live.authorized=true;expect(await resume()).toBe('authorized');expect(client.authorizeGuest).not.toHaveBeenCalled();expect(m.rows.get(sessionKey(scope)).value.apMac).toBe(scope.apMac);expect(read).toHaveBeenCalledWith(true);});
it.each([{state:'revoked'},{state:'pending'},{state:'waiting'},{state:'released'},{resetRequired:true},{expiresAt:now},{accessMode:'exempt'},{campaignId:'other'},{wlanId:'other'},{ssid:'Other'},{connectionId:'other'},{site:'other'}])('does not silently authorize ineligible ledgers: %j',async patch=>{m.rows.set(sessionKey(scope),{value:{...original,...patch}});expect(await resume()).toBe('ineligible');expect(client.authorizeGuest).not.toHaveBeenCalled();});
it('does not grant access without any stored successful session',async()=>{m.rows.clear();expect(await resume()).toBe('ineligible');expect(client.authorizeGuest).not.toHaveBeenCalled();});
it.each([{essid:'Password'},{wlanconf_id:'other'},{ap_mac:'22:33:44:55:66:99'},{is_wired:true}])('does not use a mismatched live association: %j',async patch=>{Object.assign(live,patch);await expect(resume()).rejects.toThrow();expect(client.authorizeGuest).not.toHaveBeenCalled();});
it('retains an ambiguous grant as active and retries confirmation without sending repeated grants',async()=>{client.authorizeGuest.mockImplementation(async()=>true);expect(await resume()).toBe('pending');expect(await resume()).toBe('pending');expect(client.authorizeGuest).toHaveBeenCalledTimes(1);expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(original.expiresAt);live.authorized=true;expect(await resume()).toBe('authorized');expect(client.authorizeGuest).toHaveBeenCalledTimes(1);});
it('will retry a lost native authorization after its bounded retry window without extending consent',async()=>{client.authorizeGuest.mockRejectedValueOnce(Error('controller timeout'));expect(await resume()).toBe('pending');vi.setSystemTime(now+16000);expect(await resume()).toBe('authorized');expect(client.authorizeGuest).toHaveBeenCalledTimes(2);expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(original.expiresAt);});
it('does not restore a legacy active record that predates a manual campaign reset',async()=>{m.rows.set(campaignResetKey(scope.campaignId),{value:{version:1,epoch:'manual-reset',resetAt:now-1000}});expect(await resume()).toBe('ineligible');expect(client.authorizeGuest).not.toHaveBeenCalled();});
it('fences a reset that occurs while native authorization is being restored',async()=>{client.authorizeGuest.mockImplementation(async()=>{m.rows.set(campaignResetKey(scope.campaignId),{value:{version:1,epoch:'reset-during-request',resetAt:now}});live.authorized=true;return true;});expect(await resume()).toBe('ineligible');expect(client.unauthorizeGuest).toHaveBeenCalledWith(scope.mac);expect(m.rows.get(sessionKey(scope)).value.resetRequired).toBe(true);});
it('does not renew past the Vietnam work-session boundary or campaign end',async()=>{vi.setSystemTime('2026-11-04T05:59:30Z');m.rows.set(sessionKey(scope),{value:{...original,authorizedAt:Date.parse('2026-11-04T05:00:00Z'),expiresAt:Date.parse('2026-11-04T10:00:00Z')}});m.rows.set(sessionPolicyKey(scope.campaignId),{value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:Date.parse('2026-11-04T04:00:00Z')}});expect(await resumeTimedGuest(scope,client,new Date('2026-11-04T05:59:45Z'),read)).toBe('ineligible');expect(client.authorizeGuest).not.toHaveBeenCalled();});
it('respects an exact work-session deadline even if an old ledger has a later expiry',async()=>{vi.setSystemTime('2026-11-04T06:00:00Z');m.rows.set(sessionKey(scope),{value:{...original,authorizedAt:Date.parse('2026-11-04T05:00:00Z'),expiresAt:Date.parse('2026-11-04T10:00:00Z')}});m.rows.set(sessionPolicyKey(scope.campaignId),{value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:Date.parse('2026-11-04T04:00:00Z')}});expect(await resume()).toBe('ineligible');expect(client.authorizeGuest).not.toHaveBeenCalled();});
it('does not record a failed/ambiguous native cap as confirmed for a work session',async()=>{
 m.rows.set(sessionPolicyKey(scope.campaignId),{value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:now-3600000}});live.authorized=true;client.authorizeGuest.mockResolvedValueOnce(false);
 expect(await resume()).toBe('pending');expect(m.rows.get(sessionKey(scope)).value.nativeExpiresAt).toBeUndefined();expect(await resume()).toBe('pending');vi.setSystemTime(now+16000);expect(await resume()).toBe('authorized');expect(client.authorizeGuest).toHaveBeenCalledTimes(2);
});
it('queues revocation when a reset occurs during an already-authorized AP verification',async()=>{
 live.authorized=true;read.mockImplementation(async()=>{m.rows.set(campaignResetKey(scope.campaignId),{value:{version:1,epoch:'mid-read-reset',resetAt:now}});return live;});
 expect(await resume()).toBe('ineligible');expect(m.rows.get(sessionKey(scope)).value.resetRequired).toBe(true);expect(client.unauthorizeGuest).toHaveBeenCalledWith(scope.mac);
});
it('does not resume without an exact WLAN identity when AP verification cannot supply one',async()=>{delete live.wlanconf_id;expect(await resume()).toBe('pending');expect(client.authorizeGuest).not.toHaveBeenCalled();});
it('fences Reset even when it races the final durable success write',async()=>{
 const save=m.save.getMockImplementation()!;m.save.mockImplementation(async(args:any)=>{const result=await save(args);if(args.update?.value?.roamingPending===false&&args.update.value.state==='active')m.rows.set(campaignResetKey(scope.campaignId),{value:{version:1,epoch:'final-save-reset',resetAt:now}});return result;});
 expect(await resume()).toBe('ineligible');expect(client.unauthorizeGuest).toHaveBeenCalledWith(scope.mac);expect(m.rows.get(sessionKey(scope)).value.resetRequired).toBe(true);
});
it('treats a simultaneous worker/portal MAC lease as pending instead of showing an error',async()=>{m.set.mockResolvedValue(null);expect(await resume()).toBe('pending');expect(client.authorizeGuest).not.toHaveBeenCalled();});

it('keeps missing-MAC evidence pending without issuing a grant',async()=>{live.mac='aa:bb:cc:dd:ee:00';expect(await resume()).toBe('pending');expect(client.authorizeGuest).not.toHaveBeenCalled();});
it('calculates the native minutes after slow pending persistence, without extending expiry',async()=>{
 const expiresAt=now+91000;m.rows.set(sessionKey(scope),{value:{...original,expiresAt}});const save=m.save.getMockImplementation()!;let delayed=false;
 m.save.mockImplementation(async(args:any)=>{const result=await save(args);if(!delayed&&args.update?.value?.roamingPending){delayed=true;vi.setSystemTime(now+31000);}return result;});
 expect(await resume()).toBe('pending');expect(client.authorizeGuest).not.toHaveBeenCalled();expect(m.rows.get(sessionKey(scope)).value.expiresAt).toBe(expiresAt);expect(m.rows.get(sessionKey(scope)).value.nativeExpiresAt).toBeUndefined();
});
it('does not report roaming restored when dispatch exceeded its reserved native budget',async()=>{
 client.authorizeGuest.mockImplementation(async()=>{vi.setSystemTime(Date.now()+16000);live.authorized=true;return true;});
 expect(await resume()).toBe('pending');expect(client.unauthorizeGuest).toHaveBeenCalledWith(scope.mac);expect(m.rows.get(sessionKey(scope)).value.roamingPending).toBe(true);
});
