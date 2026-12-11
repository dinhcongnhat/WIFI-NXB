import {beforeEach,describe,expect,it,vi} from 'vitest';
import {acceptPortalGrant,processPortalGrantAttempt,readPortalGrantStatus,ASSOCIATION_RETRY_LIMIT,DEVICE_AWAY,DHCP_RETRY_LIMIT} from '../src/lib/network/portal-grant-attempts';
const now=new Date('2026-11-10T01:00:00Z');
let rows:any[],db:any;
const context={mac:'aa:bb:cc:dd:ee:ff',ssid:'Open',apMac:'11:22:33:44:55:66',unifiSite:'s1',campaignId:'c1',resetEpoch:'e1',device:'mobile',attendanceSessionId:'',templateId:'t1',revisionId:'r1'};
const input=()=>({token:'signed-secret-token',context,connectionId:'conn',wlanId:'w1',sourceIp:'192.168.2.51',expiresAt:new Date(now.getTime()+3600000),now});
beforeEach(()=>{rows=[];process.env.NETWORK_CREDENTIALS_KEY='a'.repeat(64);db={portalGrantAttempt:{upsert:vi.fn(async({where,create}:any)=>{let r=rows.find(x=>x.scopeKey===where.scopeKey);if(!r){r={...create,revision:0,retries:0,leaseUntil:null,redirectUrl:null,errorCode:null};rows.push(r);}return r;}),findUnique:vi.fn(async({where}:any)=>rows.find(x=>x.id===where.id)||null),updateMany:vi.fn(async({where,data}:any)=>{const r=rows.find(x=>x.id===where.id&&(!('revision'in where)||x.revision===where.revision));if(!r)return {count:0};Object.assign(r,data);if(data.revision?.increment)r.revision=where.revision+1;return {count:1};})}};});
describe('durable consent attempt',()=>{
 it('puts a device that has left every AP to sleep, keeping its consent, and wakes it on an explicit click',async()=>{
  const a=await acceptPortalGrant(db,input());
  const missing=vi.fn().mockRejectedValue(Object.assign(new Error('not associated'),{status:409}));
  const deps={validate:vi.fn(),source:vi.fn(),authorize:missing};
  rows[0].retries=ASSOCIATION_RETRY_LIMIT-2;
  await processPortalGrantAttempt(db,a.id,{...deps,now});
  expect(rows[0]).toMatchObject({state:'retryable',errorCode:'ASSOCIATION_PENDING'});
  rows[0].retries=ASSOCIATION_RETRY_LIMIT-1;rows[0].retryAt=now;
  await processPortalGrantAttempt(db,a.id,{...deps,now});
  expect(rows[0]).toMatchObject({state:'retryable',errorCode:DEVICE_AWAY,leaseUntil:null});
  expect(rows[0].expiresAt).toEqual(new Date(now.getTime()+3600000));
  // The same attempt (same consent) is reactivated by a click, not replaced.
  const again=await acceptPortalGrant(db,{...input(),now:new Date(now.getTime()+1000)});
  expect(again).toMatchObject({id:a.id,state:'accepted',retries:0,errorCode:null});
 });
 it('F-a0e47fc235: a persistent DHCP_* 403 becomes a denial after a bounded number of retries; DHCP_UNAVAILABLE stays transient',async()=>{
  const a=await acceptPortalGrant(db,input());
  const dhcp=(code:string,status:number)=>({validate:vi.fn(),authorize:vi.fn(),source:vi.fn().mockRejectedValue(Object.assign(new Error(code),{status,diagnosticCode:code})),now});
  rows[0].retries=DHCP_RETRY_LIMIT-2;
  await processPortalGrantAttempt(db,a.id,dhcp('DHCP_IDENTITY_CHANGED',403));
  expect(rows[0]).toMatchObject({state:'retryable',errorCode:'DHCP_IDENTITY_CHANGED'});
  rows[0].retryAt=now;
  await processPortalGrantAttempt(db,a.id,dhcp('DHCP_IDENTITY_CHANGED',403));
  expect(rows[0]).toMatchObject({state:'denied',errorCode:'DHCP_IDENTITY_CHANGED'});
  const b=await acceptPortalGrant(db,{...input(),context:{...context,mac:'aa:bb:cc:dd:ee:01'}});
  const row=rows.find(r=>r.id===b.id);row.retries=DHCP_RETRY_LIMIT+5;
  await processPortalGrantAttempt(db,b.id,dhcp('DHCP_UNAVAILABLE',503));
  expect(row.state).toBe('retryable');
 });
 it('does not expire a reachable device on other transient failures',async()=>{
  const a=await acceptPortalGrant(db,input());
  rows[0].retries=ASSOCIATION_RETRY_LIMIT+5;
  await processPortalGrantAttempt(db,a.id,{validate:vi.fn(),source:vi.fn(),authorize:vi.fn().mockRejectedValue(Object.assign(new Error('controller'),{status:502})),now});
  expect(rows[0].state).toBe('retryable');
 });
 it('resets the retry counter when an explicit click reactivates an attempt',async()=>{
  const a=await acceptPortalGrant(db,input());
  Object.assign(rows[0],{state:'ready',retries:6,updatedAt:now});
  await acceptPortalGrant(db,{...input(),now:new Date(now.getTime()+10000)});
  expect(rows[0]).toMatchObject({id:a.id,state:'accepted',retries:0});
 });
 it('deduplicates repeated clicks and never stores a raw signed token',async()=>{const a=await acceptPortalGrant(db,input());const b=await acceptPortalGrant(db,{...input(),now:new Date(now.getTime()+5000)});expect(a.id).toBe(b.id);expect(rows).toHaveLength(1);expect(JSON.stringify(rows)).not.toContain('signed-secret-token');expect(b.acceptedAt).toEqual(now);});
 it('status validates the signed scope and is read-only',async()=>{const a=await acceptPortalGrant(db,input());expect(await readPortalGrantStatus(db,a.id,context,now)).toMatchObject({state:'accepted'});await expect(readPortalGrantStatus(db,a.id,{...context,mac:'aa:bb:cc:dd:ee:01'},now)).rejects.toThrow();expect(db.portalGrantAttempt.updateMany).not.toHaveBeenCalled();});
 it('worker checks current DHCP and passes original consent time to native authorization',async()=>{const a=await acceptPortalGrant(db,input());const order:string[]=[];const execute=vi.fn(async(_token:string,acceptedAt:number)=>{order.push('grant');expect(acceptedAt).toBe(now.getTime());return {redirect:'https://example.org/'};});await processPortalGrantAttempt(db,a.id,{now:new Date(now.getTime()+5000),validate:async()=>{order.push('validate');},source:async()=>{order.push('dhcp');},authorize:execute});expect(order).toEqual(['validate','dhcp','grant']);expect(rows[0]).toMatchObject({state:'ready',redirectUrl:'https://example.org/'});});
 it('does not grant after consent expiry',async()=>{const a=await acceptPortalGrant(db,input());const authorize=vi.fn();await processPortalGrantAttempt(db,a.id,{now:new Date(now.getTime()+7200000),validate:vi.fn(),source:vi.fn(),authorize});expect(authorize).not.toHaveBeenCalled();expect(rows[0].state).toBe('expired');});
 it('retains intent on transient failure and retries without extending consent',async()=>{const a=await acceptPortalGrant(db,input());const execute=vi.fn().mockRejectedValueOnce(Object.assign(new Error('offline'),{status:502})).mockResolvedValue({redirect:'https://example.org/'});const deps={validate:vi.fn(),source:vi.fn(),authorize:execute};await processPortalGrantAttempt(db,a.id,{...deps,now});expect(rows[0].state).toBe('retryable');await processPortalGrantAttempt(db,a.id,{...deps,now:new Date(now.getTime()+10000)});expect(rows[0].state).toBe('ready');expect(execute.mock.calls.every(c=>c[1]===now.getTime())).toBe(true);});
 it('rejects obsolete reset epochs before issuing native grant',async()=>{const a=await acceptPortalGrant(db,input());const authorize=vi.fn();await processPortalGrantAttempt(db,a.id,{now,validate:async()=>{throw Object.assign(Error('reset'),{status:403});},source:vi.fn(),authorize});expect(authorize).not.toHaveBeenCalled();expect(rows[0].state).toBe('denied');});
});
import {portalDurableConnectEnabled} from '../src/lib/network/portal-grant-attempts';
it('requires explicit fleet or MAC canary activation',()=>{const env={PORTAL_DURABLE_CONNECT_ENABLED:'true'};expect(portalDurableConnectEnabled(context.mac,env)).toBe(false);expect(portalDurableConnectEnabled(context.mac,{...env,PORTAL_DURABLE_CONNECT_CANARY_MACS:context.mac.toUpperCase()})).toBe(true);expect(portalDurableConnectEnabled('aa:bb:cc:dd:ee:01',{...env,PORTAL_DURABLE_CONNECT_CANARY_MACS:context.mac})).toBe(false);expect(portalDurableConnectEnabled(context.mac,{...env,PORTAL_DURABLE_CONNECT_CANARY_MACS:'*'})).toBe(true);});
it('losing the durable claim during DHCP lookup prevents native mutation',async()=>{const a=await acceptPortalGrant(db,input());const native=vi.fn();await processPortalGrantAttempt(db,a.id,{now,validate:vi.fn(),source:async()=>{rows[0].revision+=1;},authorize:native});expect(native).not.toHaveBeenCalled();expect(rows[0].state).not.toBe('ready');});
it('checks claim and fresh lease again inside the native MAC lock callback',async()=>{const a=await acceptPortalGrant(db,input());let calls=0;const native=vi.fn();await processPortalGrantAttempt(db,a.id,{now,validate:vi.fn(),source:async()=>{calls++;},authorize:async(_token,_consent,guard)=>{rows[0].revision+=1;await guard();native();return {redirect:'https://example.org/'};}});expect(calls).toBe(1);expect(native).not.toHaveBeenCalled();expect(rows[0].state).not.toBe('ready');});
it('issues one native grant when immediate wake and recovery race for the same attempt',async()=>{
 const a=await acceptPortalGrant(db,input());
 db.portalGrantAttempt.findUnique.mockImplementation(async({where}:any)=>structuredClone(rows.find(row=>row.id===where.id)||null));
 const authorize=vi.fn(async(_token,_accepted,guard)=>{await guard();return {redirect:'https://example.org/'};});
 const deps={now,validate:vi.fn(),source:vi.fn(),authorize};
 await Promise.all([processPortalGrantAttempt(db,a.id,deps),processPortalGrantAttempt(db,a.id,deps)]);
 expect(authorize).toHaveBeenCalledTimes(1);expect(rows[0].state).toBe('ready');expect(rows[0].acceptedAt).toEqual(now);
});
