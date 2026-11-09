import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import {NextRequest} from 'next/server';
const m=vi.hoisted(()=>({routers:vi.fn(),leases:vi.fn(),inspect:vi.fn(),authorize:vi.fn(),runtime:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{networkConnection:{findMany:m.routers},wifiUser:{upsert:async()=>({})}}}));
vi.mock('@/lib/mikrotik',()=>({MikrotikClient:class{rawGet=m.leases;}}));
vi.mock('@/lib/network/secrets',()=>({decryptCredentials:()=>({password:'test'})}));
vi.mock('@/lib/network/campaign-hotspot',async original=>({...await original<Record<string,unknown>>(),inspectUnifiPortal:m.inspect,authorizeUnifiPortal:m.authorize}));
vi.mock('@/lib/attendance/runtime',async original=>({...await original<Record<string,unknown>>(),resolvePortalRuntime:m.runtime,resolvePortalAccess:m.runtime}));
import {GET as portal} from '@/app/api/portal/route';
import {GET as connect} from '@/app/api/connect/route';
import {POST as login} from '@/app/api/login/route';
import {GET as legacyCallback} from '@/app/guest/s/[site]/route';
const mac='02:11:22:33:44:55',token='a'.repeat(64);
const query=new URLSearchParams({mac,ssid:'Guest',unifiSite:'default',portalSessionId:'signed-session',apMac:'02:aa:bb:cc:dd:ee'});
function request(path:string,sealed=true,body?:unknown){return new NextRequest('https://wifi.nxbctqg.net'+path,{method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),headers:{accept:'application/json','content-type':'application/json','x-forwarded-for':'192.168.2.100',...(sealed?{'x-portal-proxy-token':token,'x-portal-client-ip':'192.168.2.100','x-portal-proto':'https','x-portal-authority':'wifi.nxbctqg.net'}:{})}});}
beforeEach(()=>{
 vi.resetAllMocks();vi.stubEnv('PORTAL_SOURCE_BINDING_ENABLED','true');vi.stubEnv('PORTAL_SOURCE_PRESERVED','true');vi.stubEnv('CAPPORT_PROXY_TOKEN',token);vi.stubEnv('CAPPORT_CLIENT_CIDRS','192.168.0.0/22');vi.stubEnv('CAPPORT_INFRASTRUCTURE_IPS','192.168.0.2,192.168.1.253');vi.stubEnv('CAPPORT_DHCP_SERVER','guest');
 m.routers.mockResolvedValue([{baseUrl:'http://192.168.0.2',username:'readonly',config:{allowInsecure:true},encryptedCredentials:'test'}]);
 m.leases.mockResolvedValue([{'active-address':'192.168.2.100','active-mac-address':mac,status:'bound','active-server':'guest'}]);m.inspect.mockResolvedValue(null);
 m.runtime.mockResolvedValue({effectiveTemplateId:'t',portalSessionId:'fresh',device:'mobile',layout:{elements:[]},campaign:null,attendanceSession:null,isAlreadyRegistered:false});
 m.authorize.mockResolvedValue({redirect:'https://example.org/'});
});
afterEach(()=>vi.unstubAllEnvs());
describe('Portal route source guards',()=>{
 it('refuses forged discovery before controller inspection or signed-session issuance',async()=>{
  const response=await portal(request('/api/portal?'+query,false));expect(response.status).toBe(403);expect(m.inspect).not.toHaveBeenCalled();expect(m.runtime).not.toHaveBeenCalled();
 });
 it('refuses connect and POST login with a copied session before runtime work or authorization',async()=>{
  for(const response of [await connect(request('/api/connect?'+query,false)),await login(request('/api/login',false,Object.fromEntries(query)))])expect(response.status).toBe(403);
  expect(m.runtime).not.toHaveBeenCalled();expect(m.authorize).not.toHaveBeenCalled();
 });
 it('refuses wrong DHCP MAC even for a source with a valid seal and a copied signed session',async()=>{
  m.leases.mockResolvedValue([{'active-address':'192.168.2.100','active-mac-address':'02:ff:ff:ff:ff:ff',status:'bound'}]);
  expect((await portal(request('/api/portal?'+query))).status).toBe(403);expect((await connect(request('/api/connect?'+query))).status).toBe(403);expect((await login(request('/api/login',true,Object.fromEntries(query)))).status).toBe(403);expect(m.authorize).not.toHaveBeenCalled();
 });
 it('accepts source-preserved HTTPS discovery and both connect paths after current DHCP verification',async()=>{
  expect((await portal(request('/api/portal?'+query))).status).toBe(200);expect((await connect(request('/api/connect?'+query))).status).toBe(200);expect((await login(request('/api/login',true,Object.fromEntries(query)))).status).toBe(200);
 });
 it('rechecks the current lease immediately before connect/login grant after a runtime change',async()=>{
  m.runtime.mockImplementation(async()=>{m.leases.mockResolvedValue([{'active-address':'192.168.2.100','active-mac-address':'02:ff:ff:ff:ff:ff',status:'bound','active-server':'guest'}]);return {effectiveTemplateId:'t',portalSessionId:'fresh',device:'mobile',layout:{elements:[]},campaign:null,attendanceSession:null};});
  for(const action of [()=>connect(request('/api/connect?'+query)),()=>login(request('/api/login',true,Object.fromEntries(query)))]){
   m.leases.mockResolvedValue([{'active-address':'192.168.2.100','active-mac-address':mac,status:'bound','active-server':'guest'}]);
   expect((await action()).status).toBe(403);
  }
  expect(m.authorize).not.toHaveBeenCalled();
 });
 it('keeps the legacy HTTP UniFi callback as a redirect, then requires the new HTTPS request seal',async()=>{
  vi.stubEnv('NEXT_PUBLIC_APP_URL','https://wifi.nxbctqg.net');
  const response=await legacyCallback(new NextRequest('http://192.168.1.253/guest/s/default/?id='+mac+'&ap=02:aa:bb:cc:dd:ee&ssid=Guest'),{params:Promise.resolve({site:'default'})});
  expect(response.status).toBe(302);const target=new URL(response.headers.get('location')!);expect(target.origin).toBe('https://wifi.nxbctqg.net');expect(target.pathname).toBe('/portal');
  expect(m.authorize).not.toHaveBeenCalled();expect((await portal(request('/api/portal'+target.search,false))).status).toBe(403);expect((await portal(request('/api/portal'+target.search))).status).toBe(200);
 });
});
