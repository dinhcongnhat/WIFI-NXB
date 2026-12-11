import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const mocks = vi.hoisted(() => ({
  inspect:vi.fn(), source:vi.fn(), skipStore:new Map<string,string>(), auth: vi.fn(), watched: vi.fn(), setWatched: vi.fn(),
  db: {
    systemSetting:undefined as any,
    admin: { findUnique: vi.fn() },
    attendanceSession: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), count: vi.fn() },
    attendanceRegistration: { create: vi.fn(), update: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn() },
    template: { findUnique: vi.fn(), findFirst: vi.fn(), delete: vi.fn() },
    campaign: { findFirst: vi.fn(), findUnique: vi.fn(), count: vi.fn() },
    attendanceLog: { create: vi.fn() }, attendanceInterval: { create: vi.fn(), update: vi.fn() }, attendanceUnregisteredClient: { deleteMany: vi.fn() },
    wifiUser: { upsert: vi.fn() }, log: { create: vi.fn() }, $transaction: vi.fn(), $executeRaw: vi.fn(),
  },
}));
vi.mock('@/lib/network/campaign-hotspot',async importOriginal=>({...await importOriginal<typeof import('@/lib/network/campaign-hotspot')>(),inspectUnifiPortal:mocks.inspect}));
vi.mock('@/lib/network/portal-source',()=>({assertPortalRequestSource:mocks.source,resolveSealedRequestSource:()=>null}));
vi.mock('@/lib/prisma', () => ({ prisma: mocks.db }));
vi.mock('@/lib/auth', () => ({ authenticateRequest: mocks.auth }));
vi.mock('@/lib/redis', () => ({ redis:{get:vi.fn(async(key:string)=>mocks.skipStore.get(key)||null),set:vi.fn(async(key:string,value:string)=>{mocks.skipStore.set(key,value);return 'OK';})}, isVideoWatched: mocks.watched, setVideoWatched: mocks.setWatched }));
vi.mock('@/lib/template-publishing', () => ({ normalizeStoredMedia: (v: unknown) => v }));
vi.mock('@/lib/attendance/monitor', () => ({ broadcastSessionUpdate: vi.fn() }));
vi.mock('@/lib/unifi', () => ({ UnifiClient: class {} }));
vi.mock('@/lib/settings', () => ({ getUnifiClientFromRequest: vi.fn(async () => { throw new Error('Controller unavailable in isolated route test'); }) }));
import { GET as portal } from '@/app/api/portal/route';
import {POST as skipAttendance} from '@/app/api/attendance/portal/skip/route';
import { POST as submit } from '@/app/api/attendance/portal/submit/route';
import { POST as create, GET as list } from '@/app/api/attendance/sessions/route';
import { PATCH as update, DELETE as remove } from '@/app/api/attendance/sessions/[id]/route';
import { POST as startVideo } from '@/app/api/video-start/route';
import { POST as complete } from '@/app/api/video-complete/route';
import { GET as connect } from '@/app/api/connect/route';
import { GET as registrations, PATCH as changeRegistration } from '@/app/api/attendance/sessions/[id]/registrations/route';
import { POST as login } from '@/app/api/login/route';
import { DELETE as deleteTemplate } from '@/app/api/templates/[id]/route';
const now = new Date();
const session = { id: 'meeting', name: 'Meeting', ssid: 'Office', unifiSite: 'default', status: 'ACTIVE', startTime: new Date(now.getTime() - 3600000), endTime: new Date(now.getTime() + 3600000), targetApMacs: [], campaignId: 'campaign', templateId: 'direct', formSchema: [{ id: 'old', type: 'text', label: 'Legacy', required: true }], nameFieldKey: 'old', idFieldKey: 'old', registrations: [], createdAt: now, updatedAt: now };
const template = (id: string, gate = 'attendance_gate') => ({ id, name: id, layoutJson: { draft: true }, publishedRevisionId: `rev-${id}`, publishedRevision: { id: `rev-${id}`, layoutJson: { elements: [{ id: 'gate', type: gate, enabled: true }] } } });
const req = (url: string, body?: unknown) => new NextRequest(`http://localhost${url}`, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('MIKROTIK_HOST','192.168.1.1');
  mocks.skipStore.clear();
  mocks.source.mockReset().mockResolvedValue(null);
  mocks.inspect.mockReset().mockResolvedValue({liveVerified:true});
  mocks.db.systemSetting={findUnique:vi.fn(async()=>null),findMany:vi.fn(async()=>[]),upsert:vi.fn(async()=>({}))};
  mocks.watched.mockReset();
  mocks.auth.mockReturnValue({ id: 'admin', username: 'admin' });
  mocks.db.admin.findUnique.mockResolvedValue({id:'admin',username:'admin',role:'SUPERADMIN',disabled:false});
  mocks.db.attendanceSession.findMany.mockResolvedValue([]);
  mocks.db.attendanceRegistration.findMany.mockResolvedValue([]);
  mocks.db.attendanceSession.findFirst.mockResolvedValue(null);
  mocks.db.attendanceSession.findUnique.mockResolvedValue(session);
  mocks.db.campaign.findFirst.mockResolvedValue(null);
  mocks.db.campaign.count.mockResolvedValue(0);
  mocks.db.campaign.findUnique.mockResolvedValue({ id: 'campaign', template: template('campaign') });
  mocks.db.template.findUnique.mockImplementation(async ({ where }: any) => template(where.id));
  mocks.db.attendanceSession.count.mockResolvedValue(0);
  mocks.db.attendanceSession.update.mockImplementation(async ({ data }: any) => ({ ...session, ...data }));
  mocks.db.attendanceSession.create.mockImplementation(async ({ data }: any) => ({ ...session, ...data }));
  mocks.db.$executeRaw.mockResolvedValue(1);
  mocks.db.attendanceRegistration.create.mockImplementation(async ({ data }: any) => ({ id: 'registration', ...data }));
  mocks.db.$transaction.mockImplementation(async (fn: any) => fn(mocks.db));
});
afterEach(()=>vi.unstubAllEnvs());
// Attendance needs a verified network (security audit F-c1aba02a01): a UniFi site the controller agrees with.
const verified=(url:string)=>{
  mocks.inspect.mockImplementation(async(context:any)=>{const {resolvePortalRuntime}=await import('@/lib/attendance/runtime');return {liveVerified:false,campaign:{id:(await resolvePortalRuntime(mocks.db as any,context)).campaign?.id},connectionId:'test-controller',resolvedApMac:context.apMac};});
  return req(url.replace('/api/portal?','/api/portal?unifiSite=default&'));
};
describe('attendance/public route safety', () => {
  it('rejects forged immediate video completion before a server-started published wait',async()=>{
    mocks.db.campaign.findFirst.mockResolvedValue({id:'video-campaign',template:template('video','video_gate')});
    const data=(await(await portal(req('/api/portal?ssid=Office&mac=aa'))).json()).data;
    const response=await complete(req('/api/video-complete',{portalSessionId:data.portalSessionId,mac:'aa'}));
    expect(response.status).toBe(409);
    expect(mocks.setWatched).not.toHaveBeenCalled();
  });
  it('guest attendance skip authorizes only attendance and still requires the published video',async()=>{
    mocks.db.attendanceSession.findMany.mockResolvedValue([session]);
    mocks.db.template.findUnique.mockResolvedValue({...template('direct'),publishedRevision:{id:'rev-direct',layoutJson:{elements:[{type:'video_gate',enabled:true},{type:'attendance_gate',enabled:true}]}}});
    const unverified=(await(await portal(req('/api/portal?ssid=Office&mac=02:11:22:33:44:55'))).json()).data;
    expect(unverified.attendanceSession).toBeNull();
    expect((await skipAttendance(req('/api/attendance/portal/skip',{portalSessionId:unverified.portalSessionId,mac:'02:11:22:33:44:55',ssid:'Office'}))).status).toBe(400);
    const data=(await(await portal(verified('/api/portal?ssid=Office&mac=02:11:22:33:44:55'))).json()).data;
    expect(data.attendanceSession?.id).toBe('meeting');
    expect((await skipAttendance(req('/api/attendance/portal/skip',{portalSessionId:data.portalSessionId,mac:'02:11:22:33:44:55',ssid:'Office'}))).status).toBe(200);
    expect(mocks.db.attendanceRegistration.create).not.toHaveBeenCalled();
    expect(mocks.db.attendanceLog.create).not.toHaveBeenCalled();
    expect(mocks.setWatched).not.toHaveBeenCalled();
  });

  it('does not expose an unrelated ACTIVE meeting when SSID is absent', async () => {
    mocks.db.attendanceSession.findFirst.mockResolvedValue(session);
    const response = await portal(req('/api/portal?mac=aa'));
    expect((await response.json()).data.attendanceSession).toBeNull();
  });
  it('uses a matching meeting direct published template before its campaign and returns a stable portal session', async () => {
    mocks.db.attendanceSession.findFirst.mockResolvedValue(session);
    mocks.db.attendanceSession.findMany.mockResolvedValue([session]);
    mocks.db.campaign.findFirst.mockResolvedValue({ id: 'campaign', template: template('campaign') });
    const first = (await (await portal(verified('/api/portal?ssid=Office&mac=AA'))).json()).data;
    const second = (await (await portal(verified('/api/portal?ssid=Office&mac=aa'))).json()).data;
    expect(first.templateId).toBe('direct');
    expect(first.publishedRevisionId).toBe('rev-direct');
    expect(first.portalSessionId).toBeTruthy();
    expect(second.portalSessionId).toBe(first.portalSessionId);
    expect(first.attendanceSession.formSchema).toEqual(session.formSchema);
  });
  it('excludes meetings outside time or target AP context', async () => {
    mocks.db.attendanceSession.findFirst.mockResolvedValue(session);
    mocks.db.attendanceSession.findMany.mockResolvedValue([{ ...session, targetApMacs: ['ap-room'] }]);
    const response = await portal(req('/api/portal?ssid=Office&mac=aa&apMac=ap-other'));
    expect((await response.json()).data.attendanceSession).toBeNull();
  });
  it('rejects submit session IDs on another SSID instead of registering an arbitrary meeting', async () => {
    mocks.db.attendanceSession.findMany.mockResolvedValue([session]);
    const {resolvePortalRuntime}=await import('@/lib/attendance/runtime');
    const signed=await resolvePortalRuntime(mocks.db as any,{ssid:'Office',mac:'02:11:22:33:44:55'});
    const response = await submit(req('/api/attendance/portal/submit', { portalSessionId:signed.portalSessionId, sessionId: 'meeting', ssid: 'Other', mac: '02:11:22:33:44:55', answers: {} }));
    expect(response.status).toBe(400);
  });
  it('requires admin auth for list/create/update/delete', async () => {
    mocks.auth.mockReturnValue(null);
    expect((await list(req('/api/attendance/sessions'))).status).toBe(401);
    expect((await create(req('/api/attendance/sessions', {}))).status).toBe(401);
    expect((await update(req('/api/attendance/sessions/meeting', {}), { params: Promise.resolve({ id: 'meeting' }) })).status).toBe(401);
    expect((await remove(req('/api/attendance/sessions/meeting'), { params: Promise.resolve({ id: 'meeting' }) })).status).toBe(401);
  });
  it('validates update date order through the same create rules', async () => {
    const response = await update(req('/api/attendance/sessions/meeting', { endTime: '2000-01-01T00:00:00Z' }), { params: Promise.resolve({ id: 'meeting' }) });
    expect(response.status).toBe(400);
  });
  it('preserves legacy formSchema when editing and writes the optional direct template', async () => {
    const response = await update(req('/api/attendance/sessions/meeting', { templateId: 'new', campaignId: null, name: 'New name' }), { params: Promise.resolve({ id: 'meeting' }) });
    expect(response.status).toBe(200);
    const saved = (await response.json()).data;
    expect(saved.templateId).toBe('new');
    expect(saved.campaignId).toBeNull();
    expect(saved.formSchema).toEqual(session.formSchema);
  });
  it('rejects activation when direct template lacks a published enabled attendance gate', async () => {
    mocks.db.attendanceSession.findUnique.mockResolvedValue({ ...session, status: 'READY' });
    mocks.db.template.findUnique.mockResolvedValue({ ...template('direct'), publishedRevision: null });
    expect((await update(req('/api/attendance/sessions/meeting', { status: 'ACTIVE' }), { params: Promise.resolve({ id: 'meeting' }) })).status).toBe(400);
  });
  it('blocks deleting a template a campaign still uses instead of cascading the campaign away', async () => {
    mocks.db.campaign.count.mockResolvedValue(1);
    expect((await deleteTemplate(req('/api/templates/direct'), { params: Promise.resolve({ id: 'direct' }) })).status).toBe(409);
    expect(mocks.db.template.delete).not.toHaveBeenCalled();
  });
  it('blocks deleting a directly referenced template', async () => {
    mocks.db.attendanceSession.count.mockResolvedValue(1);
    expect((await deleteTemplate(req('/api/templates/direct'), { params: Promise.resolve({ id: 'direct' }) })).status).toBe(409);
  });
  it('rejects arbitrary announcement IDs as video completion sessions', async () => {
    expect((await complete(req('/api/video-complete', { sessionId: 'announcement-id', mac: 'aa' }))).status).toBe(400);
    expect(mocks.setWatched).not.toHaveBeenCalled();
  });
  it('blocks redirect-based connect until published video has been completed', async () => {
    const videoSession = { ...session, templateId: 'video' };
    mocks.db.attendanceSession.findFirst.mockResolvedValue(videoSession);
    mocks.db.attendanceSession.findMany.mockResolvedValue([videoSession]);
    mocks.db.template.findUnique.mockResolvedValue(template('video', 'video_gate'));
    const response = await connect(req('/api/connect?ssid=Office&mac=aa&trial=http://192.168.1.1/login'));
    expect(response.status).toBe(403);
  });
  it('protects registration reads and device changes with admin auth', async () => {
    mocks.auth.mockReturnValue(null);
    expect((await registrations(req('/api/attendance/sessions/meeting/registrations'), { params: Promise.resolve({ id: 'meeting' }) })).status).toBe(401);
    expect((await changeRegistration(req('/api/attendance/sessions/meeting/registrations', {}), { params: Promise.resolve({ id: 'meeting' }) })).status).toBe(401);
  });
  it('does not expose the internal attendance identity hash in registration responses', async () => {
    mocks.db.attendanceRegistration.findMany.mockResolvedValue([{id:'reg',identityKey:'opaque-internal-key',identityValue:'Nguyễn Văn A',displayName:'Nguyễn Văn A',intervals:[],deviceHistories:[]}]);
    const response=await registrations(req('/api/attendance/sessions/meeting/registrations'),{params:Promise.resolve({id:'meeting'})});
    expect(response.status).toBe(200);
    const payload=await response.json();
    expect(payload.data[0]).not.toHaveProperty('identityKey');
    expect(payload.data[0].displayName).toBe('Nguyễn Văn A');
  });
  it('refuses an activation on a template whose only video settings are draft settings', async () => {
    const video = { ...template('draft-video', 'banner'), layoutJson: { elements: [{ type: 'video_gate', enabled: true }] } };
    mocks.db.campaign.findFirst.mockResolvedValue({ id: 'draft-video-campaign', template: video });
    const data = (await (await portal(req('/api/portal?ssid=Office&mac=aa'))).json()).data;
    const response = await login(req('/api/login', { ssid: 'Office', mac: 'aa', portalSessionId: data.portalSessionId, trial: 'http://192.168.1.1/login' }));
    expect(response.status).toBe(200);
    expect(mocks.watched).not.toHaveBeenCalled();
  });
  it('completes the published video using the issued portal token and permits the same token on connect', async () => {
    mocks.db.campaign.findFirst.mockResolvedValue({ id: 'video-campaign', template: template('video', 'video_gate') });
    const data = (await (await portal(req('/api/portal?ssid=Office&mac=AA'))).json()).data;
    const body={portalSessionId:data.portalSessionId,mac:'aa'};
    expect((await startVideo(req('/api/video-start',body))).status).toBe(200);
    for(const [key,value] of mocks.skipStore)if(key.startsWith('video-wait:'))mocks.skipStore.set(key,String(Number(value)-5000));
    const completion = await complete(req('/api/video-complete',body));
    expect(completion.status).toBe(200);
    mocks.watched.mockResolvedValue(true);
    const response = await connect(req(`/api/connect?mac=AA&portalSessionId=${encodeURIComponent(data.portalSessionId)}&trial=http://192.168.1.1/login`));
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toContain('192.168.1.1/login');
  });
  it('does not let another MAC reuse a video completion token', async () => {
    mocks.db.attendanceSession.findMany.mockResolvedValue([{ ...session, templateId: 'video' }]);
    mocks.db.template.findUnique.mockResolvedValue(template('video', 'video_gate'));
    const data = (await (await portal(req('/api/portal?ssid=Office&mac=aa'))).json()).data;
    const response = await complete(req('/api/video-complete', { portalSessionId: data.portalSessionId, mac: 'bb' }));
    expect(response.status).toBe(400);
    expect(mocks.setWatched).not.toHaveBeenCalled();
  });
  it('closes existing intervals when attendance is switched off without ending the meeting',async()=>{
    const joinedAt=new Date(Date.now()-60000);
    mocks.db.attendanceSession.findUnique.mockResolvedValue({...session,registrations:[{id:'reg',intervals:[{id:'interval',joinedAt}]}]});
    mocks.db.attendanceInterval.update.mockImplementation(async({data}:any)=>({id:'interval',joinedAt,...data}));
    const response=await update(req('/api/attendance/sessions/meeting',{attendanceEnabled:false}),{params:Promise.resolve({id:'meeting'})});
    expect(response.status).toBe(200);
    expect(mocks.db.attendanceInterval.update).toHaveBeenCalledWith(expect.objectContaining({where:{id:'interval'},data:expect.objectContaining({leftAt:expect.any(Date)})}));
    expect((await response.json()).data.status).toBe('ACTIVE');
  });
  it('closes intervals and ends a meeting as one transaction', async () => {
    const joinedAt = new Date(Date.now() - 60000);
    const current = { ...session, registrations: [{ id: 'reg', intervals: [{ id: 'interval', joinedAt }] }] };
    let transactional = false;
    let savedLeftAt: Date | undefined;
    mocks.db.attendanceSession.findUnique.mockResolvedValue(current);
    mocks.db.$transaction.mockImplementation(async (fn: any) => { transactional = true; const result = await fn(mocks.db); transactional = false; return result; });
    mocks.db.attendanceInterval.update.mockImplementation(async ({ data }: any) => { expect(transactional).toBe(true); savedLeftAt = data.leftAt; return data; });
    const response = await update(req('/api/attendance/sessions/meeting', { status: 'ENDED' }), { params: Promise.resolve({ id: 'meeting' }) });
    expect(response.status).toBe(200);
    const data = (await response.json()).data;
    expect(data.status).toBe('ENDED');
    expect(data.endedAt).toBe(savedLeftAt?.toISOString());
  });

  it('does not treat an announcement controller in a legacy V2 video slot as video completion', async () => {
    const invalidVideo = template('announcement-only');
    invalidVideo.publishedRevision.layoutJson = { schemaVersion: 2, variants: { mobile: { flow: { videoGate: { element: { type: 'announcement', enabled: true } } }, sections: [] } } } as any;
    mocks.db.attendanceSession.findMany.mockResolvedValue([{ ...session, templateId: invalidVideo.id }]);
    mocks.db.template.findUnique.mockResolvedValue(invalidVideo);
    const data = (await (await portal(req('/api/portal?ssid=Office&mac=aa'))).json()).data;
    const response = await complete(req('/api/video-complete', { portalSessionId: data.portalSessionId, mac: 'aa' }));
    expect(response.status).toBe(400);
    expect(mocks.setWatched).not.toHaveBeenCalled();
  });

  it('ignores forged campaign selectors rather than removing published video policy', async () => {
    const protectedCampaign = { id: 'protected', template: template('protected', 'video_gate') };
    mocks.db.campaign.findFirst.mockImplementation(async ({ where }: any) => where.id === 'nonexistent' ? null : protectedCampaign);
    const result = await connect(req('/api/connect?ssid=Office&mac=aa&campaignId=nonexistent&trial=http://192.168.1.1/login'));
    expect(result.status).toBe(403);
    const response = await login(req('/api/login', { ssid: 'Office', mac: 'aa', campaignId: 'nonexistent', trial: 'http://192.168.1.1/login' }));
    expect(response.status).toBe(403);
  });
  it('cannot authorize unsigned clients that omit network context through a protected portal', async () => {
    mocks.db.attendanceSession.findMany.mockResolvedValue([session]);
    const protectedCampaign = { id: 'protected', template: template('protected', 'video_gate') };
    mocks.db.campaign.findFirst.mockImplementation(async ({ where }: any) => where.portalEnabled ? null : protectedCampaign);
    expect((await connect(req('/api/connect?mac=aa&trial=http://192.168.1.1/login'))).status).toBe(403);
    expect((await login(req('/api/login', { mac: 'aa', trial: 'http://192.168.1.1/login' }))).status).toBe(403);
  });
  it('requires a signed context even for an already registered meeting participant', async () => {
    mocks.db.attendanceSession.findMany.mockResolvedValue([session]);
    mocks.db.attendanceRegistration.findFirst.mockResolvedValue({ id: 'registration' });
    expect((await connect(req('/api/connect?ssid=Office&mac=aa&trial=http://192.168.1.1/login'))).status).toBe(403);
  });
  it('does not match an AP-scoped meeting when the router cannot supply an AP', async () => {
    mocks.db.attendanceSession.findMany.mockResolvedValue([{ ...session, targetApMacs: ['ap-room'] }]);
    const data = (await (await portal(req('/api/portal?ssid=Office&mac=aa'))).json()).data;
    expect(data.attendanceSession).toBeNull();
  });
  it('refuses ambiguous AP-less meeting enrollment and authorization', async () => {
    mocks.db.attendanceSession.findMany.mockResolvedValue([{ ...session, targetApMacs: ['ap-one'] }, { ...session, id: 'second', targetApMacs: ['ap-two'] }]);
    const data = (await (await portal(req('/api/portal?ssid=Office&mac=aa'))).json()).data;
    expect(data.attendanceSession).toBeNull();
    expect((await connect(req(`/api/connect?mac=aa&portalSessionId=${encodeURIComponent(data.portalSessionId)}&trial=http://192.168.1.1/login`))).status).toBe(403);
    expect((await submit(req('/api/attendance/portal/submit', { sessionId: 'meeting', ssid: 'Office', mac: 'aa', answers: { old: 'Visitor' } }))).status).toBe(400);
  });
  it('signs and returns the requested device, and a gate visible on any variant applies to every device', async () => {
    const deviceTemplate = template('devices');
    const variant = (enabled: boolean, hidden = false) => ({ flow: { videoGate: { hidden, element: { type: 'video_gate', enabled } } }, sections: [] });
    deviceTemplate.publishedRevision.layoutJson = { schemaVersion: 2, variants: { mobile: variant(false), tablet: variant(true, true), desktop: variant(true) } } as any;
    mocks.db.campaign.findFirst.mockResolvedValue({ id: 'devices', template: deviceTemplate });
    const mobile = (await (await portal(req('/api/portal?ssid=Office&mac=aa&device=mobile'))).json()).data;
    const desktop = (await (await portal(req('/api/portal?ssid=Office&mac=aa&device=desktop'))).json()).data;
    const tablet = (await (await portal(req('/api/portal?ssid=Office&mac=aa&device=tablet'))).json()).data;
    expect(desktop.params.device).toBe('desktop');
    expect(desktop.portalSessionId).not.toBe(mobile.portalSessionId);
    for (const data of [mobile, tablet, desktop]) {
      expect((await complete(req('/api/video-complete', { portalSessionId: data.portalSessionId, mac: 'aa' }))).status).toBe(409);
      expect((await connect(req(`/api/connect?mac=aa&portalSessionId=${encodeURIComponent(data.portalSessionId)}&trial=http://192.168.1.1/login`))).status).toBe(403);
    }
    const ungated = template('ungated');
    ungated.publishedRevision.layoutJson = { schemaVersion: 2, variants: { mobile: variant(false), tablet: variant(true, true), desktop: variant(false) } } as any;
    mocks.db.campaign.findFirst.mockResolvedValue({ id: 'ungated', template: ungated });
    const open = (await (await portal(req('/api/portal?ssid=Office&mac=aa&device=desktop'))).json()).data;
    expect((await connect(req(`/api/connect?mac=aa&portalSessionId=${encodeURIComponent(open.portalSessionId)}&trial=http://192.168.1.1/login`))).status).toBe(302);
  });
  it('rejects invalid public device selectors and attempts to change a signed device', async () => {
    expect((await portal(req('/api/portal?ssid=Office&mac=aa&device=television'))).status).toBe(400);
    const data = (await (await portal(req('/api/portal?ssid=Office&mac=aa&device=mobile'))).json()).data;
    expect((await connect(req(`/api/connect?mac=aa&device=desktop&portalSessionId=${encodeURIComponent(data.portalSessionId)}&trial=http://192.168.1.1/login`))).status).toBe(400);
  });
  it('requires visible attendance controllers on every V2 device before activation', async () => {
    const candidate = template('incomplete-attendance');
    const variant = (hidden: boolean) => ({ flow: { attendanceGate: { hidden, element: { type: 'attendance_gate', enabled: true } } }, sections: [] });
    candidate.publishedRevision.layoutJson = { schemaVersion: 2, variants: { mobile: variant(false), tablet: variant(false), desktop: variant(true) } } as any;
    mocks.db.attendanceSession.findUnique.mockResolvedValue({ ...session, status: 'READY' });
    mocks.db.template.findUnique.mockResolvedValue(candidate);
    expect((await update(req('/api/attendance/sessions/meeting', { status: 'ACTIVE' }), { params: Promise.resolve({ id: 'meeting' }) })).status).toBe(400);
  });

  it('does not authorize an empty fallback token without a resolved published portal', async () => {
    const data = (await (await portal(req('/api/portal?mac=aa'))).json()).data;
    const response = await connect(req(`/api/connect?mac=aa&portalSessionId=${encodeURIComponent(data.portalSessionId)}&trial=http://192.168.1.1/login`));
    expect(response.status).toBe(403);
  });

});

describe('meeting management and month filters',()=>{
 it('accepts month/search/status filters and validates bad input',async()=>{
  const response=await list(req('/api/attendance/sessions?month=2026-10&search=Hội&status=ENDED&page=2&limit=25'));
  expect(response.status).toBe(200);
  const input=mocks.db.attendanceSession.findMany.mock.calls[0][0];
  expect(input.skip).toBe(25);expect(input.where.startTime.gte.toISOString()).toBe('2026-09-30T17:00:00.000Z');
  expect((await list(req('/api/attendance/sessions?month=2026-99'))).status).toBe(400);
 });
 it('allows correcting an ended meeting name while preserving sealed network configuration',async()=>{
  mocks.db.attendanceSession.findUnique.mockResolvedValue({...session,status:'ENDED'});
  expect((await update(req('/api/attendance/sessions/meeting',{name:'Tên đã sửa'}),{params:Promise.resolve({id:'meeting'})})).status).toBe(200);
  expect((await update(req('/api/attendance/sessions/meeting',{ssid:'Other'}),{params:Promise.resolve({id:'meeting'})})).status).toBe(409);
 });
 it('requires ending active meetings before deletion but supports deletion of ended meetings with history',async()=>{
  expect((await remove(req('/api/attendance/sessions/meeting'),{params:Promise.resolve({id:'meeting'})})).status).toBe(409);
  expect(mocks.db.attendanceSession.delete).not.toHaveBeenCalled();
  mocks.db.attendanceSession.findUnique.mockResolvedValue({...session,status:'ENDED',registrations:[{id:'existing'}]});
  mocks.db.systemSetting={findMany:vi.fn(async()=>[])};
  expect((await remove(req('/api/attendance/sessions/meeting'),{params:Promise.resolve({id:'meeting'})})).status).toBe(200);
  expect(mocks.db.attendanceSession.delete).toHaveBeenCalledWith({where:{id:'meeting'}});
 });
});

describe('meeting deletion waits for native WiFi cleanup',()=>{
 const removeMeeting=()=>remove(req('/api/attendance/sessions/meeting'),{params:Promise.resolve({id:'meeting'})});
 it('ends a future READY reservation directly without activating or accruing attendance',async()=>{
  const ready={...session,status:'READY',startTime:new Date(Date.now()+3600000),endTime:new Date('2099-12-31T23:59:59Z')};
  mocks.db.attendanceSession.findUnique.mockResolvedValue(ready);
  const response=await update(req('/api/attendance/sessions/meeting',{status:'ENDED'}),{params:Promise.resolve({id:'meeting'})});
  expect(response.status).toBe(200);
  const ended=(await response.json()).data;
  expect(ended.status).toBe('ENDED');
  expect(ended.endedAt).toBeTruthy();
  expect(mocks.db.attendanceInterval.create).not.toHaveBeenCalled();
  expect(mocks.db.attendanceLog.create.mock.calls.some(([input]:any)=>input.data.type==='SESSION_START')).toBe(false);
 });
 it('requires ending READY before deletion because WiFi ownership starts immediately',async()=>{
  mocks.db.attendanceSession.findUnique.mockResolvedValue({...session,status:'READY'});
  expect((await removeMeeting()).status).toBe(409);
  expect(mocks.db.attendanceSession.delete).not.toHaveBeenCalled();
 });
 it.each([
  {key:'attendance:meeting-wifi:owned:controller:default',value:{owners:['meeting']}},
  {key:'attendance:meeting-wifi:owned:controller:default',value:{owners:[],consentOwners:['meeting']}},
  {key:'attendance:meeting-wifi:cleanup:controller:default',value:{meetingIds:['meeting']}},
  {key:'campaignHotspot:session:controller:default:aa:bb:cc:dd:ee:ff',value:{campaignId:'meeting_meeting',state:'pending'}},
  {key:'campaignHotspot:session:controller:default:aa:bb:cc:dd:ee:ff',value:{campaignId:'meeting_meeting',state:'active'}},
  {key:'campaignHotspot:session:controller:default:aa:bb:cc:dd:ee:ff',value:{campaignId:'meeting_meeting',state:'waiting'}},
 ])('preserves the ended row while cleanup evidence remains: $key $value',async record=>{
  mocks.db.attendanceSession.findUnique.mockResolvedValue({...session,status:'ENDED'});
  mocks.db.systemSetting={findMany:vi.fn(async({where}:any)=>record.key.startsWith('campaignHotspot:session:')?(where.value?.equals==='meeting_meeting'?[record]:[]):(where.OR?[record]:[]))};
  expect((await removeMeeting()).status).toBe(409);
  expect(mocks.db.attendanceSession.delete).not.toHaveBeenCalled();
 });
 it('retains an ended meeting during cleanup then permits deletion after native revocation',async()=>{
  const records=[{key:'attendance:meeting-wifi:cleanup:c:default',value:{meetingIds:['meeting']}}];
  mocks.db.systemSetting={findUnique:vi.fn(async()=>null),upsert:vi.fn(async()=>({})),findMany:vi.fn(async({where}:any)=>where.OR?records:[])};
  const end=await update(req('/api/attendance/sessions/meeting',{status:'ENDED'}),{params:Promise.resolve({id:'meeting'})});
  expect(end.status).toBe(200);
  const ended=(await end.json()).data;
  mocks.db.attendanceSession.findUnique.mockResolvedValue(ended);
  expect((await removeMeeting()).status).toBe(409);
  expect(mocks.db.attendanceSession.delete).not.toHaveBeenCalled();
  records.splice(0);
  expect((await removeMeeting()).status).toBe(200);
  expect(mocks.db.attendanceSession.delete).toHaveBeenCalledWith({where:{id:'meeting'}});
 });
 it('allows ended deletion after ownership and cleanup queue clear and native sessions are revoked or released',async()=>{
  mocks.db.attendanceSession.findUnique.mockResolvedValue({...session,status:'ENDED'});
  mocks.db.systemSetting={findMany:vi.fn(async({where}:any)=>where.value?.equals==='meeting_meeting'?[{key:'campaignHotspot:session:c:default:aa',value:{campaignId:'meeting_meeting',state:'revoked'}},{key:'campaignHotspot:session:c:default:bb',value:{campaignId:'meeting_meeting',state:'released'}}]:[])};
  expect((await removeMeeting()).status).toBe(200);
  expect(mocks.db.attendanceSession.delete).toHaveBeenCalledWith({where:{id:'meeting'}});
 });
});


describe('signed attendance submissions',()=>{
 beforeEach(()=>{mocks.db.attendanceRegistration.findUnique.mockResolvedValue(null);mocks.db.attendanceRegistration.findFirst.mockResolvedValue(null);mocks.db.attendanceRegistration.update.mockImplementation(async({where,data}:any)=>({id:where.id,...data}));});
 const mac='02:11:22:33:44:55',apMac='a4:f8:ff:32:b4:b7';
 const identitySession={...session,formSchema:[{id:'fullname',type:'text',label:'Họ và tên',required:true},{id:'work_unit',type:'text',label:'Cơ quan / Đơn vị công tác',required:true}],nameFieldKey:'fullname',idFieldKey:'fullname'};
 async function identityBody(deviceMac:string,answers:Record<string,unknown>,meeting=identitySession){
  mocks.db.attendanceSession.findMany.mockResolvedValue([meeting]);
  const {resolvePortalRuntime}=await import('@/lib/attendance/runtime');
  const data=await resolvePortalRuntime(mocks.db as any,{ssid:'Office',mac:deviceMac,apMac,unifiSite:'default'});
  return {portalSessionId:data.portalSessionId,sessionId:meeting.id,ssid:'Office',mac:deviceMac,apMac,unifiSite:'default',answers};
 }
 async function body(overrides:Record<string,unknown>={}){
  mocks.db.attendanceSession.findMany.mockResolvedValue([session]);
  const {resolvePortalRuntime}=await import('@/lib/attendance/runtime');
  const data=await resolvePortalRuntime(mocks.db as any,{ssid:'Office',mac,apMac,unifiSite:'default'});
  return {portalSessionId:data.portalSessionId,sessionId:session.id,ssid:'Office',mac,apMac,unifiSite:'default',answers:{old:'Visitor'},...overrides};
 }
 const post=(body:unknown)=>submit(req('/api/attendance/portal/submit',body));
 const noWrites=()=>{expect(mocks.db.attendanceRegistration.create).not.toHaveBeenCalled();expect(mocks.db.attendanceRegistration.update).not.toHaveBeenCalled();expect(mocks.db.attendanceInterval.create).not.toHaveBeenCalled();expect(mocks.db.attendanceLog.create).not.toHaveBeenCalled();};
 it.each([undefined,'','forged'])('rejects missing or invalid token %s before writes',async token=>{expect((await post(await body({portalSessionId:token}))).status).toBe(400);noWrites();});
 it.each([{mac:'02:11:22:33:44:66'},{ssid:'Other'},{apMac:'a4:f8:ff:32:c5:58'},{unifiSite:'other'},{sessionId:'other'},{device:'desktop'}])('rejects signed scope mismatch %j',async override=>{expect((await post(await body(override))).status).toBe(400);noWrites();});
 it.each(['aa','01:11:22:33:44:55','ff:ff:ff:ff:ff:ff','00:00:00:00:00:00'])('rejects unusable MAC even in a signed context %s',async invalid=>{const b=await body({mac:invalid});const {resolvePortalRuntime}=await import('@/lib/attendance/runtime');b.portalSessionId=(await resolvePortalRuntime(mocks.db as any,{ssid:'Office',mac:invalid,apMac,unifiSite:'default'})).portalSessionId;expect((await post(b)).status).toBe(400);noWrites();});
 it('rejects an issued token after its meeting expires',async()=>{const b=await body();mocks.db.attendanceSession.findMany.mockResolvedValue([{...session,endTime:new Date(Date.now()-1)}]);expect((await post(b)).status).toBe(404);noWrites();});
 it('rejects PRESENT when the signed AP no longer matches live association',async()=>{const b=await body();const {CampaignHotspotError}=await import('@/lib/network/campaign-hotspot-policy');mocks.inspect.mockRejectedValue(new CampaignHotspotError('WiFi location changed',409));expect((await post(b)).status).toBe(409);noWrites();});
 it('never caches successful or rejected attendance responses',async()=>{
  const b=await body();
  expect((await post(b)).headers.get('cache-control')).toBe('no-store');
  expect((await post({...b,portalSessionId:'forged'})).headers.get('cache-control')).toBe('no-store');
 });
 it('redacts unexpected persistence errors from application logs',async()=>{
  const b=await body();
  const log=vi.spyOn(console,'error').mockImplementation(()=>{});
  mocks.db.attendanceRegistration.create.mockRejectedValueOnce(new Error('Prisma payload contains private attendee answers'));
  try{const response=await post(b);expect(response.status).toBe(500);expect(response.headers.get('cache-control')).toBe('no-store');expect(log).toHaveBeenCalled();expect(JSON.stringify(log.mock.calls)).not.toContain('private attendee');expect(log.mock.calls.every(args=>args.every(value=>typeof value==='string'))).toBe(true);}finally{log.mockRestore();}
 });
 it('prevents one signed device from registering multiple identities',async()=>{
  const b=await body();
  mocks.db.attendanceRegistration.findMany.mockResolvedValue([{id:'original',identityKey:'old',identityValue:'Already registered',displayName:'Already registered',formAnswers:{old:'Already registered'},primaryMac:mac}]);
  const response=await post(b);
  expect(response.status).toBe(409);
  expect((await response.json()).isDeviceConflict).toBe(true);
  noWrites();
 });
 it('checks sealed network source before writing and ignores forged body IP',async()=>{const b=await body({ip:'1.2.3.4'});mocks.source.mockResolvedValue('192.168.1.50');expect((await post(b)).status).toBe(200);expect(mocks.source).toHaveBeenCalledWith(expect.any(Request),mac);expect(mocks.db.attendanceRegistration.create.mock.calls[0][0].data.primaryIp).toBe('192.168.1.50');});
 it('does not accept a DHCP or proxy rejection',async()=>{const b=await body();const {CampaignHotspotError}=await import('@/lib/network/campaign-hotspot-policy');mocks.source.mockRejectedValue(new CampaignHotspotError('Source rejected',403));expect((await post(b)).status).toBe(403);noWrites();});
 it.each([{old:'Visitor',extra:'x'},{old:{}},{old:['Visitor']},{old:'x'.repeat(2049)}])('rejects invalid answers %j',async answers=>{expect((await post(await body({answers}))).status).toBe(422);noWrites();});
 it('rejects actual oversized JSON without a length header',async()=>{expect((await post(await body({answers:{old:'x'.repeat(17000)}}))).status).toBe(413);noWrites();});
 it('rejects advertised oversized body and malformed JSON',async()=>{const r=new NextRequest('http://localhost/api/attendance/portal/submit',{method:'POST',body:'{}',headers:{'content-length':'17000'}});expect((await submit(r)).status).toBe(413);expect((await submit(new NextRequest(r.url,{method:'POST',body:'{'}))).status).toBe(400);noWrites();});
 it('accepts repeat signed submission without duplicating attendance intervals',async()=>{const b=await body();expect((await post(b)).status).toBe(200);const saved=mocks.db.attendanceRegistration.create.mock.calls[0][0].data;const existing={id:'registered',...saved,intervals:[]};mocks.db.attendanceRegistration.findMany.mockResolvedValue([existing]);mocks.db.attendanceRegistration.findUnique.mockResolvedValue(existing);expect((await post(b)).status).toBe(200);expect(mocks.db.attendanceInterval.create).toHaveBeenCalledTimes(1);expect(mocks.db.attendanceRegistration.update).toHaveBeenCalledTimes(1);});
 it('allows identical names when their departments differ',async()=>{
  const previous={id:'previous',sessionId:'meeting',identityKey:'old',identityValue:'Nguyễn Duy Trinh',displayName:'Nguyễn Duy Trinh',formAnswers:{fullname:'Nguyễn Duy Trinh',work_unit:'Phòng Biên tập'},primaryMac:'02:00:00:00:00:01'};
  mocks.db.attendanceRegistration.findMany.mockResolvedValue([previous]);
  const response=await post(await identityBody(mac,{fullname:'Nguyễn Duy Trinh',work_unit:'Phòng Kế toán'}));
  expect(response.status).toBe(200);
  expect(mocks.db.attendanceRegistration.create.mock.calls[0][0].data.identityKey).toBeTruthy();
 });
 it('asks for a phone number when name and department already belong to another attendee',async()=>{
  mocks.db.attendanceRegistration.findMany.mockResolvedValue([{id:'previous',sessionId:'meeting',identityKey:'old',identityValue:'Nguyễn Duy Trinh',displayName:'Nguyễn Duy Trinh',formAnswers:{fullname:'Nguyễn Duy Trinh',work_unit:'Phòng Biên tập'},primaryMac:'02:00:00:00:00:01'}]);
  const response=await post(await identityBody(mac,{fullname:'Nguyễn Duy Trinh',work_unit:'Phòng Biên tập'}));
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({code:'DUPLICATE_ATTENDEE_PHONE_REQUIRED',requiredField:'__duplicate_attendee_phone'});
  expect(mocks.db.attendanceRegistration.create).not.toHaveBeenCalled();
 });
 it('reuses an optional phone field already present in the configured form',async()=>{
  const meeting={...identitySession,formSchema:[...identitySession.formSchema,{id:'mobile',type:'phone',label:'Số điện thoại',required:false}]};
  mocks.db.attendanceRegistration.findMany.mockResolvedValue([{id:'previous',sessionId:'meeting',identityKey:'old',identityValue:'Nguyễn Duy Trinh',displayName:'Nguyễn Duy Trinh',formAnswers:{fullname:'Nguyễn Duy Trinh',work_unit:'Phòng Biên tập'},primaryMac:'02:00:00:00:00:01'}]);
  const response=await post(await identityBody(mac,{fullname:'Nguyễn Duy Trinh',work_unit:'Phòng Biên tập'},meeting));
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({code:'DUPLICATE_ATTENDEE_PHONE_REQUIRED',requiredField:'mobile'});
 });
 it('registers a same-name same-department attendee with a distinct phone and blocks reusing that phone on another device',async()=>{
  const previous={id:'previous',sessionId:'meeting',identityKey:'old',identityValue:'Nguyễn Duy Trinh',displayName:'Nguyễn Duy Trinh',formAnswers:{fullname:'Nguyễn Duy Trinh',work_unit:'Phòng Biên tập'},primaryMac:'02:00:00:00:00:01'};
  mocks.db.attendanceRegistration.findMany.mockResolvedValue([previous]);
  const answers={fullname:'Nguyễn Duy Trinh',work_unit:'Phòng Biên tập',__duplicate_attendee_phone:'0912345678'};
  const response=await post(await identityBody(mac,answers));
  expect(response.status).toBe(200);
  expect(mocks.db.attendanceRegistration.create.mock.calls[0][0].data.formAnswers.__duplicate_attendee_phone).toBe('0912345678');
  expect(mocks.db.attendanceRegistration.create.mock.calls[0][0].data.identityKey).not.toBe(previous.identityKey);
 });
 it('prevents a second device from reusing the same phone for a same-name same-department attendee',async()=>{
  const samePerson={id:'previous',sessionId:'meeting',identityKey:'old',identityValue:'Nguyễn Duy Trinh',displayName:'Nguyễn Duy Trinh',formAnswers:{fullname:'Nguyễn Duy Trinh',work_unit:'Phòng Biên tập',__duplicate_attendee_phone:'0912345678'},primaryMac:'02:00:00:00:00:01'};
  mocks.db.attendanceRegistration.findMany.mockResolvedValue([samePerson]);
  const response=await post(await identityBody(mac,{fullname:'Nguyễn Duy Trinh',work_unit:'Phòng Biên tập',__duplicate_attendee_phone:'+84 912 345 678'}));
  expect(response.status).toBe(409);
  expect((await response.json()).code).toBe('ATTENDANCE_DEVICE_CONFLICT');
  expect(mocks.db.attendanceRegistration.create).not.toHaveBeenCalled();
 });
 it('protects guest skip against a rejected network source',async()=>{const b=await body();const {CampaignHotspotError}=await import('@/lib/network/campaign-hotspot-policy');mocks.source.mockRejectedValue(new CampaignHotspotError('Source rejected',403));expect((await skipAttendance(req('/api/attendance/portal/skip',b))).status).toBe(403);expect(mocks.skipStore.size).toBe(0);});
  it('never resolves meetings, registrations or gateway SSIDs for an unverified portal request (F-c1aba02a01)', async () => {
    mocks.db.attendanceSession.findMany.mockResolvedValue([session]);
    mocks.db.attendanceRegistration.findFirst.mockResolvedValue({ id: 'registered', status: 'PRESENT' });
    const data = (await (await portal(req('/api/portal?ssid=Office&mac=02:11:22:33:44:55'))).json()).data;
    expect(data.attendanceSession).toBeNull();
    expect(data.isAlreadyRegistered).toBe(false);
    expect(mocks.source).toHaveBeenCalled();
    expect((await submit(req('/api/attendance/portal/submit', { portalSessionId: data.portalSessionId, mac: '02:11:22:33:44:55', answers: { old: 'Visitor' } }))).status).toBe(400);
    vi.stubEnv('HOTSPOT_GATEWAY_NETWORKS', '192.168.8.0/22=hs-meeting=Office');
    expect((await portal(req('/api/portal?ssid=Office&mac=02:11:22:33:44:55'))).status).toBe(403);
  });
  it('serves only published revisions for an explicit templateId (F-9bb80094f9, F-770f449ed0)', async () => {
    mocks.db.template.findFirst.mockResolvedValue(null);
    const data = (await (await portal(req('/api/portal?templateId=draft-only'))).json()).data;
    expect(data.templateId).toBeNull();
    expect(JSON.stringify(data.layout)).not.toContain('"draft"');
    for (const call of mocks.db.template.findFirst.mock.calls) expect(call[0].where).toMatchObject({ status: 'published', publishedRevisionId: { not: null } });
  });
});
