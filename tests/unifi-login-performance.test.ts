import {beforeEach,describe,it,expect,vi} from 'vitest';
const mocks=vi.hoisted(()=>({fetch:vi.fn()}));vi.mock('@/lib/network/transport',()=>({deviceFetch:mocks.fetch}));
import {UnifiClient} from '@/lib/unifi';
import {hotspotClient} from '@/lib/network/campaign-hotspot';
describe('UniFi portal login request count',()=>{
 beforeEach(()=>{vi.clearAllMocks();UnifiClient.clearSessionCache();});
 it('logs in once before parallel controller reads instead of making unauthenticated round trips',async()=>{
  let logins=0,unauthenticated=0;
  mocks.fetch.mockImplementation(async(url:string,init:any)=>{if(url.endsWith('/api/login')){logins++;await new Promise(r=>setTimeout(r,5));return new Response(JSON.stringify({meta:{rc:'ok'}}),{headers:{'set-cookie':'unifises=one; Path=/'}});}if(!init.headers.Cookie){unauthenticated++;return new Response(JSON.stringify({meta:{rc:'error',msg:'api.err.LoginRequired'}}),{status:401});}return new Response(JSON.stringify({meta:{rc:'ok'},data:[]}));});
  const c=hotspotClient({isDefault:true,baseUrl:'https://controller.test',username:'test',credentials:{password:'test'},config:{site:'default'}} as any,'default');
  await Promise.all(['stat/sta','rest/wlanconf','get/setting'].map(p=>c.siteRequest(p)));
  expect(logins).toBe(1);expect(unauthenticated).toBe(0);expect(mocks.fetch).toHaveBeenCalledTimes(4);
 });
});
it('bounds temporary block across reauthentication and keeps unblock usable after cancellation',async()=>{
 UnifiClient.clearSessionCache();const deadline=new AbortController();const original=AbortSignal.timeout;
 vi.spyOn(AbortSignal,'timeout').mockImplementation(ms=>ms===10000?deadline.signal:original(ms));
 let blockStarted:()=>void=()=>{};const started=new Promise<void>(r=>{blockStarted=r;});
 mocks.fetch.mockImplementation(async(url:string,init:any)=>{
  if(url.endsWith('/api/login'))return new Response(JSON.stringify({meta:{rc:'ok'}}),{headers:{'set-cookie':'unifises=one; Path=/'}});
  const body=init.body?JSON.parse(init.body):{};
  if(body.cmd==='block-sta'){blockStarted();return new Promise((_resolve,reject)=>{init.signal.addEventListener('abort',()=>reject(Error('deadline expired')),{once:true});});}
  return new Response(JSON.stringify({meta:{rc:'ok'},data:[]}));
 });
 const c=hotspotClient({isDefault:true,baseUrl:'https://bounded.test',username:'test',credentials:{password:'test'},config:{site:'default'}} as any,'default');
 const task=c.blockClient('e2:d7:1e:a5:60:95');await started;deadline.abort();
 try{await expect(task).rejects.toThrow();expect(await c.unblockClient('e2:d7:1e:a5:60:95')).toBe(true);}finally{vi.restoreAllMocks();}
},2000);
