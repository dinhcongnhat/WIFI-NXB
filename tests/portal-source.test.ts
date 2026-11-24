import {describe,it,expect,vi} from 'vitest';
import {assertPortalRequestSource,resolveSealedRequestSource} from '../src/lib/network/portal-source';

const mac='02:11:22:33:44:55';
const env={PORTAL_SOURCE_BINDING_ENABLED:'true',PORTAL_SOURCE_PRESERVED:'true',CAPPORT_PROXY_TOKEN:'a'.repeat(64),CAPPORT_CLIENT_CIDRS:'192.168.0.0/22',CAPPORT_INFRASTRUCTURE_IPS:'192.168.0.2,192.168.1.253',CAPPORT_DHCP_SERVER:'guest'};
const lease={address:'192.168.2.99','mac-address':'02:99:99:99:99:99','active-address':'192.168.2.100','active-mac-address':mac,status:'bound','active-server':'guest'};
const request=(headers:Record<string,string>={})=>new Request('https://wifi.nxbctqg.net/api/portal?ip=192.168.2.101',{headers:{host:'127.0.0.1:3001','x-portal-client-ip':'192.168.2.100','x-portal-proxy-token':env.CAPPORT_PROXY_TOKEN,'x-portal-proto':'https','x-portal-authority':'wifi.nxbctqg.net',...headers}});

describe('Portal transport identity',()=>{
 it('uses the sealed external source through the frontend relay, independently of payload IP and CAPPORT enablement',async()=>{
  expect(resolveSealedRequestSource(request(),env)).toBe('192.168.2.100');
  expect(await assertPortalRequestSource(request(),mac,{env,readLeases:async()=>[lease]})).toBe('192.168.2.100');
 });
 it('rejects arbitrary forwarded headers and unsealed HTTP callbacks before reading DHCP',async()=>{
  const readLeases=vi.fn();
  const cases:Record<string,string>[]=[{'x-portal-proxy-token':'','x-forwarded-for':'192.168.2.100','x-real-ip':'192.168.2.100'},{'x-portal-proto':'http'},{'x-portal-authority':'evil.example'},{'x-portal-client-ip':'192.168.2.100, 192.168.2.101'}];
  for(const headers of cases){
   await expect(assertPortalRequestSource(request(headers),mac,{env,readLeases})).rejects.toMatchObject({status:403});
  }
  expect(readLeases).not.toHaveBeenCalled();
 });
 it('rejects infrastructure, remote sources and missing deployment preservation proof',async()=>{
  for(const source of ['192.168.0.2','8.8.8.8','192.168.8.100'])await expect(assertPortalRequestSource(request({'x-portal-client-ip':source}),mac,{env,readLeases:async()=>[lease]})).rejects.toMatchObject({status:403});
  await expect(assertPortalRequestSource(request(),mac,{env:{...env,PORTAL_SOURCE_PRESERVED:'false'},readLeases:async()=>[lease]})).rejects.toMatchObject({status:503});
 });
 it('requires a unique bound DHCP active identity and refuses wrong MAC, duplicate leases, stale or disabled leases',async()=>{
  for(const leases of [[],[lease,lease],[{...lease,'active-mac-address':'02:ff:ff:ff:ff:ff'}],[{...lease,status:'waiting'}],[{...lease,disabled:'true'}],[{...lease,'active-server':'other'}]])await expect(assertPortalRequestSource(request(),mac,{env,readLeases:async()=>leases})).rejects.toMatchObject({status:403});
  await expect(assertPortalRequestSource(request(),'unknown',{env,readLeases:async()=>[lease]})).rejects.toMatchObject({status:403});
 });
 it('accepts a listed second DHCP server (meeting VLAN) and an old lease for the same MAC on the other server',async()=>{
  const multi={...env,CAPPORT_CLIENT_CIDRS:'192.168.0.0/22,192.168.11.0/24',CAPPORT_DHCP_SERVER:'guest, dhcp-meeting'};
  const vlan={...lease,'active-address':'192.168.11.20',address:'192.168.11.20','active-server':'dhcp-meeting'},old={...lease,'active-address':'192.168.2.50',address:'192.168.2.50'};
  const req=request({'x-portal-client-ip':'192.168.11.20'});
  expect(await assertPortalRequestSource(req,mac,{env:multi,readLeases:async()=>[vlan,old]})).toBe('192.168.11.20');
  await expect(assertPortalRequestSource(req,mac,{env:multi,readLeases:async()=>[vlan,{...vlan,'active-address':'192.168.11.21',address:'192.168.11.21'}]})).rejects.toMatchObject({status:403});
  await expect(assertPortalRequestSource(req,mac,{env:{...multi,CAPPORT_DHCP_SERVER:'guest'},readLeases:async()=>[vlan]})).rejects.toMatchObject({status:403});
 });
 it('permits same-IP roaming and old-page requests with a current lease without binding to an old AP or trusting prior authorization',async()=>{
  for(const path of ['/api/portal','/api/connect?portalSessionId=old','/api/login']){
   const req=new Request('https://wifi.nxbctqg.net'+path,{headers:request().headers});
   expect(await assertPortalRequestSource(req,mac,{env,readLeases:async()=>[lease]})).toBe('192.168.2.100');
  }
 });
 it('fails closed generically on DHCP outage and preserves staged disabled behavior without dependency work',async()=>{
  await expect(assertPortalRequestSource(request(),mac,{env,readLeases:async()=>{throw Error('password should not escape');}})).rejects.toMatchObject({status:503,message:'Không xác minh được nguồn kết nối WiFi. Vui lòng thử lại.'});
  const readLeases=vi.fn();expect(await assertPortalRequestSource(request(),mac,{env:{},readLeases})).toBeNull();expect(readLeases).not.toHaveBeenCalled();
 });
});

import {assertPortalLeaseSource} from '../src/lib/network/portal-source';
it('classifies DHCP conflicts and foreign-server leases without permitting authorization',async()=>{
 const env={PORTAL_SOURCE_BINDING_ENABLED:'true',PORTAL_SOURCE_PRESERVED:'true',CAPPORT_DHCP_SERVER:'dhcp-lan'};
 await expect(assertPortalLeaseSource('192.168.2.51','aa:bb:cc:dd:ee:ff',{env,readLeases:async()=>[{address:'192.168.2.51',status:'conflict'}]})).rejects.toMatchObject({diagnosticCode:'DHCP_IP_CONFLICT'});
 await expect(assertPortalLeaseSource('192.168.2.51','aa:bb:cc:dd:ee:ff',{env,readLeases:async()=>[{address:'192.168.2.51','mac-address':'aa:bb:cc:dd:ee:ff',status:'bound',server:'other'}]})).rejects.toMatchObject({diagnosticCode:'DHCP_SERVER_MISMATCH'});
});
