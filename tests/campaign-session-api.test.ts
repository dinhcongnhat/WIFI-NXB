import {beforeEach,it,expect,vi} from 'vitest';
import {NextRequest} from 'next/server';
const m=vi.hoisted(()=>({role:'ADMIN',campaign:vi.fn(),find:vi.fn(),upsert:vi.fn(),audit:vi.fn(),queue:vi.fn()}));
vi.mock('@/lib/api-access',()=>({getIdentity:async()=>({id:'admin',username:'admin',role:m.role}),withPermission:(level:string,handler:any)=>async(...args:any[])=>m.role==='NONE'?new Response(null,{status:401}):(level==='admin'&&m.role!=='ADMIN'||level==='operate'&&m.role==='VIEWER')?new Response(null,{status:403}):handler(...args)}));
vi.mock('@/lib/prisma',()=>{const db={campaign:{findUnique:m.campaign},systemSetting:{findUnique:m.find,upsert:m.upsert},auditLog:{create:m.audit}};return {prisma:{...db,$transaction:async(fn:any)=>fn(db)}};});
vi.mock('@/lib/network/campaign-session-management',()=>({queueCampaignDisconnect:m.queue}));
import {GET,PUT,POST} from '@/app/api/campaigns/[id]/session-policy/route';
const context={params:Promise.resolve({id:'c1'})};
const req=(method='GET',data?:unknown)=>new NextRequest('https://portal.test/api/campaigns/c1/session-policy',{method,...(data!==undefined?{body:JSON.stringify(data)}:{})});
beforeEach(()=>{vi.resetAllMocks();m.role='ADMIN';m.campaign.mockResolvedValue({id:'c1'});m.find.mockResolvedValue(null);m.queue.mockResolvedValue({queued:2});});
it('reads the existing default and saves 30/60 minute policies with audit, without kicking anyone implicitly',async()=>{
 expect((await(await GET(req(),context)).json()).data.sessionMinutes).toBe(240);
 for(const sessionMinutes of [30,60]){const r=await PUT(req('PUT',{sessionMinutes}),context);expect(r.status).toBe(200);expect((await r.json()).data.sessionMinutes).toBe(sessionMinutes);}
 expect(m.audit).toHaveBeenCalledTimes(2);expect(m.queue).not.toHaveBeenCalled();
});
it.each([0,-1,1.1,'30',1441,null])('rejects invalid policy input %s without changing storage',async sessionMinutes=>{expect((await PUT(req('PUT',{sessionMinutes}),context)).status).toBe(400);expect(m.upsert).not.toHaveBeenCalled();});
it('rejects missing campaigns, anonymous/read-only writes and non-admin disconnects',async()=>{
 m.campaign.mockResolvedValue(null);expect((await GET(req(),context)).status).toBe(404);
 m.role='NONE';expect((await PUT(req('PUT',{sessionMinutes:30}),context)).status).toBe(401);
 m.role='VIEWER';expect((await PUT(req('PUT',{sessionMinutes:30}),context)).status).toBe(403);
 m.role='OPERATOR';expect((await POST(req('POST'),context)).status).toBe(403);expect(m.queue).not.toHaveBeenCalled();
});
it('queues a reset only for the selected campaign',async()=>{const r=await POST(req('POST'),context);expect(r.status).toBe(202);expect(m.queue).toHaveBeenCalledWith('c1');expect((await r.json()).data.queued).toBe(2);});
it('persists and audits the work-session toggle with a stable activation time',async()=>{
 const response=await PUT(req('PUT',{sessionMinutes:60,workSessionEnabled:true}),context);expect(response.status).toBe(200);
 const value=m.upsert.mock.calls[0][0].create.value;expect(value.workSessionEnabled).toBe(true);expect(value.workSessionEnabledAt).toEqual(expect.any(Number));
 expect(m.audit.mock.calls[0][0].data.after).toEqual(value);
 m.find.mockResolvedValue({value});await PUT(req('PUT',{sessionMinutes:30,workSessionEnabled:true}),context);
 expect(m.upsert.mock.calls[1][0].create.value.workSessionEnabledAt).toBe(value.workSessionEnabledAt);
});
it.each(['true',1,null])('rejects invalid toggle %s',async workSessionEnabled=>{
 expect((await PUT(req('PUT',{sessionMinutes:30,workSessionEnabled}),context)).status).toBe(400);expect(m.upsert).not.toHaveBeenCalled();
});
it('preserves a saved work-session toggle for legacy clients that only send minutes',async()=>{
 m.find.mockResolvedValue({value:{version:1,sessionMinutes:60,workSessionEnabled:true,workSessionEnabledAt:123}});
 await PUT(req('PUT',{sessionMinutes:30}),context);
 expect(m.upsert.mock.calls[0][0].create.value).toMatchObject({workSessionEnabled:true,workSessionEnabledAt:123});
});
it('returns the stored work-session state so the dialog opens with "Phiên làm việc" checked',async()=>{
 m.find.mockResolvedValue({value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:1793748943870}});
 const data=(await(await GET(req(),context)).json()).data;
 expect(data).toMatchObject({workSessionEnabled:true,sessionMinutes:240,resetTimes:['00:59','13:30']});
 expect(data.workResetMode).toBeUndefined();
});
it('saves the once-a-day (00:59) Reset schedule, keeps it on later saves, and switches back',async()=>{
 const enabledAt=1793748943870;
 m.find.mockResolvedValue({value:{version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:enabledAt}});
 expect((await PUT(req('PUT',{sessionMinutes:240,workSessionEnabled:true,workResetMode:'nightly'}),context)).status).toBe(200);
 const nightly=m.upsert.mock.calls[0][0].create.value;
 expect(nightly).toEqual({version:1,sessionMinutes:240,workSessionEnabled:true,workSessionEnabledAt:enabledAt,workResetMode:'nightly'});
 m.find.mockResolvedValue({value:nightly});
 expect((await(await GET(req(),context)).json()).data.workResetMode).toBe('nightly');
 await PUT(req('PUT',{sessionMinutes:240,workSessionEnabled:true}),context);
 expect(m.upsert.mock.calls[1][0].create.value.workResetMode).toBe('nightly');
 await PUT(req('PUT',{sessionMinutes:240,workSessionEnabled:true,workResetMode:'twice'}),context);
 expect(m.upsert.mock.calls[2][0].create.value.workResetMode).toBeUndefined();
});
it('rejects an unknown Reset schedule',async()=>{expect((await PUT(req('PUT',{sessionMinutes:240,workResetMode:'weekly'}),context)).status).toBe(400);expect(m.upsert).not.toHaveBeenCalled();});
