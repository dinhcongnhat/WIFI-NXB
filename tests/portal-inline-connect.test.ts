import {describe,it,expect} from 'vitest';
import {NextRequest} from 'next/server';
import {wifiConnectionSuccess} from '../src/lib/network/portal-success';
import {portalConnectionPending,portalConnectionFailure} from '../src/lib/network/portal-connection-pending';
const request=()=>new NextRequest('https://wifi.nxbctqg.net/api/connect?portalSessionId=test',{headers:{Accept:'application/json'}});
describe('same-page WiFi connection status',()=>{
 it('returns a target only after confirmed success without fetching the external website',async()=>{
  const r=wifiConnectionSuccess('https://www.nxbctqg.org.vn/',request());expect(r.status).toBe(200);expect(await r.json()).toEqual({success:true,data:{authorized:true,redirectUrl:'https://www.nxbctqg.org.vn/'}});
 });
 it('keeps pending authorization on the portal instead of returning a new HTML page',async()=>{
  const r=portalConnectionPending(request());expect(r.status).toBe(202);expect((await r.json()).code).toBe('UNIFI_AUTHORIZATION_PENDING');expect(r.headers.get('Retry-After')).toBe('2');
 });
 it('returns an actionable failure without navigation to an error page',async()=>{
  const r=portalConnectionFailure(request(),403,'Phiên WiFi đã thay đổi.');expect(r.status).toBe(403);expect(await r.json()).toMatchObject({success:false,error:'Phiên WiFi đã thay đổi.',portalUrl:'/portal'});
 });
});
