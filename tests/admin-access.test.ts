import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
const mocks = vi.hoisted(() => ({ identity: vi.fn(), findAdmin: vi.fn(), revoked: vi.fn(async () => 0) }));
vi.mock('@/lib/auth', () => ({ authenticateRequest: mocks.identity }));
vi.mock('@/lib/redis', () => ({ redis: { exists: mocks.revoked, eval: async () => [1, 60000] } }));
vi.mock('@/lib/prisma', () => ({ prisma: { admin: { findUnique: mocks.findAdmin } } }));
import { canAccessFeature, effectivePermissions, hasPermission, normalizePermissions, requiresAdminAction } from '@/lib/permissions';
import { withPermission } from '@/lib/api-access';
import { encryptCredentials, decryptCredentials, redactSecrets } from '@/lib/network/secrets';

beforeEach(() => {
  mocks.revoked.mockResolvedValue(0);
  mocks.identity.mockReturnValue({ id: 'staff', role: 'SUPERADMIN' });
  mocks.findAdmin.mockResolvedValue({ id: 'staff', username: 'staff', role: 'OPERATOR', permissions: { unifi: 'view', mikrotik: 'view' }, disabled: false });
  process.env.NETWORK_CREDENTIALS_KEY = 'c4e099d70f089efb6d30ca3a95934d8c4564ebc9836dca55290331621480920c';
});
describe('administration authorization', () => {
  it('grants routes by feature and access, Superadmin-only for unmapped or admin routes', () => {
    const ops = { monitor: 'view', unifi: 'edit' };
    expect(hasPermission('OPERATOR', ops, 'read', '/api/monitor/summary')).toBe(true);
    expect(hasPermission('OPERATOR', ops, 'operate', '/api/monitor/targets')).toBe(false);
    expect(hasPermission('OPERATOR', ops, 'operate', '/api/unifi/devices')).toBe(true);
    expect(hasPermission('OPERATOR', ops, 'read', '/api/mikrotik/overview')).toBe(false);
    expect(hasPermission('OPERATOR', ops, 'read', '/api/templates')).toBe(false);
    expect(hasPermission('OPERATOR', ops, 'admin', '/api/unifi/raw')).toBe(false);
    expect(hasPermission('OPERATOR', ops, 'read', '/api/settings')).toBe(false);
    expect(hasPermission('OPERATOR', ops, 'read', '/api/new-unmapped-route')).toBe(false);
    expect(hasPermission('SUPERADMIN', {}, 'admin', '/api/settings')).toBe(true);
    expect(hasPermission('unexpected', ops, 'read', '/api/monitor/summary')).toBe(false);
    expect(hasPermission('ADMIN', ops, 'read', '/api/monitor/summary')).toBe(false);
  });
  it('lets embedded pickers read related features without granting their edits', () => {
    const editor = { campaigns: 'edit' };
    expect(hasPermission('EDITOR', editor, 'read', '/api/templates')).toBe(true);
    expect(hasPermission('EDITOR', editor, 'operate', '/api/templates/abc')).toBe(false);
    expect(hasPermission('EDITOR', editor, 'operate', '/api/media/uploads')).toBe(true);
    expect(hasPermission('EDITOR', { attendance: 'edit' }, 'read', '/api/campaigns')).toBe(true);
    expect(hasPermission('EDITOR', { attendance: 'edit' }, 'operate', '/api/campaigns')).toBe(false);
    expect(hasPermission('OPERATOR', { unifi: 'view' }, 'read', '/api/network/connections')).toBe(true);
    expect(hasPermission('OPERATOR', { unifi: 'edit' }, 'operate', '/api/network/connections')).toBe(false);
  });
  it('lets every active account use its own session and MFA endpoints', () => {
    expect(hasPermission('EDITOR', { media: 'view' }, 'operate', '/api/auth/mfa')).toBe(true);
    expect(hasPermission('OPERATOR', { monitor: 'view' }, 'read', '/api/auth/me')).toBe(true);
  });
  it('ignores unknown features and values in stored permissions', () => {
    expect(normalizePermissions({ monitor: 'view', unifi: 'admin', root: 'edit', reports: 'edit' })).toEqual({ monitor: 'view', reports: 'edit' });
    expect(normalizePermissions(['monitor'])).toEqual({});
    expect(effectivePermissions('SUPERADMIN', {}).mikrotik).toBe('edit');
    expect(canAccessFeature('OPERATOR', { monitor: 'edit' }, 'monitor', 'view')).toBe(true);
    expect(canAccessFeature('OPERATOR', { monitor: 'view' }, 'monitor', 'edit')).toBe(false);
  });
  it('never trusts the role in an old token after the account was demoted', async () => {
    const handler = vi.fn(async () => NextResponse.json({ success: true }));
    const response = await withPermission('operate', handler)(new NextRequest('http://localhost/api/unifi/devices', {method:'POST', headers:{'content-type':'application/json'},body:JSON.stringify({action:'rename'})}));
    expect(response.status).toBe(403); expect(handler).not.toHaveBeenCalled();
  });
  it('rejects missing, deleted and disabled identities before touching the operation', async () => {
    const handler = vi.fn(async () => NextResponse.json({success:true})); const route = withPermission('read', handler);
    mocks.identity.mockReturnValue(null);
    expect((await route(new NextRequest('http://localhost/api/settings'))).status).toBe(401);
    mocks.identity.mockReturnValue({id:'staff'}); mocks.findAdmin.mockResolvedValue(null);
    expect((await route(new NextRequest('http://localhost/api/settings'))).status).toBe(401);
    mocks.findAdmin.mockResolvedValue({id:'staff',role:'SUPERADMIN',disabled:true});
    expect((await route(new NextRequest('http://localhost/api/settings'))).status).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });
  it('restricts lifecycle commands even when submitted to an operator endpoint', async () => {
    expect(requiresAdminAction({action:'reboot'})).toBe(true);
    expect(requiresAdminAction({path:'/system/reboot',method:'POST'})).toBe(true);
    expect(requiresAdminAction({action:'rename'})).toBe(false);
    mocks.findAdmin.mockResolvedValue({id:'staff',username:'staff',role:'OPERATOR',permissions:{unifi:'edit'}});
    const route = withPermission('operate', async () => NextResponse.json({success:true}));
    expect((await route(new NextRequest('http://localhost/api/unifi/devices',{method:'POST',body:JSON.stringify({action:'forget'})}))).status).toBe(403);
  });
  it('rejects cookie-authenticated cross-origin writes', async () => {
    mocks.findAdmin.mockResolvedValue({id:'staff',username:'staff',role:'SUPERADMIN'});
    const route = withPermission('operate', async () => NextResponse.json({success:true}));
    const response = await route(new NextRequest('http://localhost/api/settings',{method:'POST',headers:{cookie:'token=jwt',origin:'https://unrelated.invalid'},body:'{}'}));
    expect(response.status).toBe(403);
  });
  it('accepts an authenticated same-origin bearer write through the LAN frontend proxy',async()=>{
    mocks.findAdmin.mockResolvedValue({id:'staff',username:'staff',role:'SUPERADMIN'});
    const handler=vi.fn(async()=>NextResponse.json({success:true}));
    const route=withPermission('admin',handler);
    const response=await route(new NextRequest('http://127.0.0.1:3001/api/network/connections',{method:'POST',headers:{authorization:'Bearer jwt',origin:'http://192.168.1.56:3000','sec-fetch-site':'same-origin'},body:'{}'}));
    expect(response.status).toBe(200);expect(handler).toHaveBeenCalled();
    const rejected=await route(new NextRequest('http://127.0.0.1:3001/api/network/connections',{method:'POST',headers:{authorization:'Bearer jwt',origin:'https://unrelated.invalid','sec-fetch-site':'cross-site'},body:'{}'}));
    expect(rejected.status).toBe(403);
  });
});
describe('connection secrets', () => {
  it('encrypts with authenticated encryption and detects corruption and wrong keys', () => {
    const secret = {password:'device-secret',apiKey:'private-key'};
    const encrypted=encryptCredentials(secret);
    expect(encrypted).not.toContain('device-secret'); expect(decryptCredentials(encrypted)).toEqual(secret);
    expect(()=>decryptCredentials(encrypted.slice(0,-4)+'AAAA')).toThrow();
    process.env.NETWORK_CREDENTIALS_KEY='0'.repeat(64);
    expect(()=>decryptCredentials(encrypted)).toThrow();
  });
  it('requires an explicit encryption key instead of a hardcoded fallback', () => {
    delete process.env.NETWORK_CREDENTIALS_KEY;
    expect(()=>encryptCredentials({password:'secret'})).toThrow(/NETWORK_CREDENTIALS_KEY/);
  });
  it('redacts nested credentials while preserving values needed for auditing', () => {
    expect(redactSecrets({host:'router',password:'secret',nested:{'wpa-psk':'wifi',apiKey:'token',port:443},items:[{authorization:'Bearer secret'}]})).toEqual({host:'router',password:'[REDACTED]',nested:{'wpa-psk':'[REDACTED]',apiKey:'[REDACTED]',port:443},items:[{authorization:'[REDACTED]'}]});
  });
});
describe('read-only network responses',()=>{
 it('masks device configuration secrets for view-only accounts while preserving network information',async()=>{
  const route=withPermission('read',async()=>NextResponse.json({success:true,data:{ssid:'Office',wpaPsk:'office-secret',nested:{password:'secret'}}}));
  const response=await route(new NextRequest('http://localhost/api/unifi/ssids'));
  expect((await response.json()).data).toEqual({ssid:'Office',wpaPsk:'[REDACTED]',nested:{password:'[REDACTED]'}});
 });
});

it('rejects password-only or previous-generation sessions after MFA enrollment',async()=>{
 mocks.identity.mockReturnValue({id:'staff'});mocks.findAdmin.mockResolvedValue({id:'staff',username:'staff',role:'SUPERADMIN',disabled:false,mfaEnabled:true,mfaGeneration:'current'});
 const route=withPermission('read',async()=>NextResponse.json({success:true}));expect((await route(new NextRequest('http://localhost/api/settings'))).status).toBe(401);
 mocks.identity.mockReturnValue({id:'staff',mfaGeneration:'old'});expect((await route(new NextRequest('http://localhost/api/settings'))).status).toBe(401);
 mocks.identity.mockReturnValue({id:'staff',mfaGeneration:'current'});expect((await route(new NextRequest('http://localhost/api/settings'))).status).toBe(200);
});
it('does not revive pre-enrollment sessions after MFA is disabled',async()=>{
 mocks.identity.mockReturnValue({id:'staff',mfaGeneration:'old'});mocks.findAdmin.mockResolvedValue({id:'staff',username:'staff',role:'SUPERADMIN',disabled:false,mfaEnabled:false,mfaGeneration:'disabled-generation'});
 expect((await withPermission('read',async()=>NextResponse.json({success:true}))(new NextRequest('http://localhost/api/settings'))).status).toBe(401);
});

describe('feature-scoped API enforcement',()=>{
 it('serves a monitor-only account its tab and refuses every other feature',async()=>{
  mocks.findAdmin.mockResolvedValue({id:'staff',username:'giamsat',role:'OPERATOR',permissions:{monitor:'view'},disabled:false});
  const handler=vi.fn(async()=>NextResponse.json({success:true}));
  expect((await withPermission('read',handler)(new NextRequest('http://localhost/api/monitor/summary'))).status).toBe(200);
  for(const path of ['/api/unifi/devices','/api/mikrotik/overview','/api/campaigns','/api/reports','/api/dashboard','/api/admin/accounts'])
   expect((await withPermission('read',handler)(new NextRequest('http://localhost'+path))).status).toBe(403);
  expect((await withPermission('operate',handler)(new NextRequest('http://localhost/api/monitor/events/1/acknowledge',{method:'POST',body:'{}'}))).status).toBe(403);
  expect(handler).toHaveBeenCalledTimes(1);
 });
 it('applies permission changes on the next request without a new login',async()=>{
  const route=withPermission('read',async()=>NextResponse.json({success:true}));
  mocks.findAdmin.mockResolvedValue({id:'staff',username:'staff',role:'OPERATOR',permissions:{unifi:'view'},disabled:false});
  expect((await route(new NextRequest('http://localhost/api/unifi/devices'))).status).toBe(200);
  mocks.findAdmin.mockResolvedValue({id:'staff',username:'staff',role:'OPERATOR',permissions:{monitor:'view'},disabled:false});
  expect((await route(new NextRequest('http://localhost/api/unifi/devices'))).status).toBe(403);
 });
 it('returns network secrets unmasked only with edit access',async()=>{
  const route=withPermission('read',async()=>NextResponse.json({success:true,data:{wpaPsk:'office-secret'}}));
  mocks.findAdmin.mockResolvedValue({id:'staff',username:'staff',role:'OPERATOR',permissions:{unifi:'edit'},disabled:false});
  expect((await (await route(new NextRequest('http://localhost/api/unifi/ssids'))).json()).data.wpaPsk).toBe('office-secret');
 });
});

describe('security audit regressions: content type and session revocation',()=>{
 const operator={id:'staff',username:'staff',role:'OPERATOR',permissions:{unifi:'edit',campaigns:'edit',mikrotik:'edit'},disabled:false};
 it('never skips the Superadmin action check because of a non-JSON Content-Type (F-ab0fc1d6fb, F-8b693453bb, F-405d350a2d)',async()=>{
  mocks.findAdmin.mockResolvedValue(operator);
  const handler=vi.fn(async(req:NextRequest)=>NextResponse.json({success:true,body:await req.json()}));
  for(const [path,body] of [['/api/unifi/devices',{action:'forget',deviceId:'x'}],['/api/announcements',{action:'reset-wifi',title:'t'}],['/api/mikrotik/system',{action:'reboot'}]] as const){
   for(const type of ['application/octet-stream','application/x-www-form-urlencoded','text/html','multipart/form-data; boundary=x']){
    const response=await withPermission('operate',handler)(new NextRequest('http://localhost'+path,{method:'POST',headers:{'content-type':type},body:JSON.stringify(body)}));
    expect(response.status).toBe(415);
   }
   for(const type of ['application/json','application/json ; charset=utf-8','text/plain;charset=UTF-8']){
    const response=await withPermission('operate',handler)(new NextRequest('http://localhost'+path,{method:'POST',headers:{'content-type':type},body:JSON.stringify(body)}));
    expect(response.status).toBe(403);
   }
  }
  expect(handler).not.toHaveBeenCalled();
 });
 it('still accepts the declared binary and multipart upload routes',async()=>{
  mocks.findAdmin.mockResolvedValue({...operator,permissions:{media:'edit'}});
  const handler=vi.fn(async()=>NextResponse.json({success:true}));
  expect((await withPermission('operate',handler)(new NextRequest('http://localhost/api/upload',{method:'POST',headers:{'content-type':'multipart/form-data; boundary=x'},body:'--x--'}))).status).toBe(200);
  expect((await withPermission('operate',handler)(new NextRequest('http://localhost/api/media/uploads/abc/parts/1',{method:'PUT',headers:{'content-type':'application/octet-stream'},body:'bytes'}))).status).toBe(200);
  expect((await withPermission('operate',handler)(new NextRequest('http://localhost/api/upload',{method:'DELETE',headers:{'content-type':'multipart/form-data; boundary=x'},body:'{}'}))).status).toBe(415);
 });
 it('rejects tokens issued before a password reset or disable (F-4084fad9e6, F-65aec57403)',async()=>{
  const route=withPermission('read',async()=>NextResponse.json({success:true}));
  mocks.findAdmin.mockResolvedValue({...operator,tokenVersion:2});
  mocks.identity.mockReturnValue({id:'staff',tv:1});expect((await route(new NextRequest('http://localhost/api/unifi/devices'))).status).toBe(401);
  mocks.identity.mockReturnValue({id:'staff'});expect((await route(new NextRequest('http://localhost/api/unifi/devices'))).status).toBe(401);
  mocks.identity.mockReturnValue({id:'staff',tv:2});expect((await route(new NextRequest('http://localhost/api/unifi/devices'))).status).toBe(200);
 });
 it('rejects a logged-out token held in the server-side denylist (F-da52722e76)',async()=>{
  const route=withPermission('read',async()=>NextResponse.json({success:true}));
  mocks.findAdmin.mockResolvedValue(operator);
  mocks.revoked.mockResolvedValue(1);
  expect((await route(new NextRequest('http://localhost/api/unifi/devices',{headers:{authorization:'Bearer jwt'}}))).status).toBe(401);
  mocks.revoked.mockRejectedValue(Error('redis down'));
  expect((await route(new NextRequest('http://localhost/api/unifi/devices',{headers:{authorization:'Bearer jwt'}}))).status).toBe(200);
 });
});
describe('F-91ac4c1540 controller secret redaction',()=>{
 it('redacts UniFi x_* secret fields, pre-shared keys and Basic credentials',async()=>{
  const {redactSecrets}=await import('@/lib/network/secrets');
  expect(redactSecrets({name:'Guest',x_passphrase:'p',x_iapp_key:'k',iapp_key:'k2','pre-shared-key':'psk',enabled:true})).toEqual({name:'Guest',x_passphrase:'[REDACTED]',x_iapp_key:'[REDACTED]',iapp_key:'[REDACTED]','pre-shared-key':'[REDACTED]',enabled:true});
  expect(redactSecrets('Authorization: Basic dXNlcjpwYXNz passphrase=abc FTP://u:p@host')).toBe('Authorization: Basic [REDACTED] passphrase=[REDACTED] FTP://[REDACTED]@host');
 });
});
