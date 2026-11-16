import {afterAll,beforeAll,beforeEach,describe,it,expect,vi} from 'vitest';
import Redis from 'ioredis';
import {randomUUID} from 'node:crypto';
const m=vi.hoisted(()=>({get:vi.fn(),set:vi.fn(),eval:vi.fn()}));
vi.mock('@/lib/redis',()=>({redis:m}));
import {publishAssociationHints,readAssociationHints,mergeAssociationHints} from '@/lib/network/unifi-association-hints';
const url=process.env.TEST_REDIS_URL;
describe.runIf(!!url)('atomic AP hint publication on Redis',()=>{
 let redis:Redis;const connection='test-'+randomUUID(),site='s',key=`unifi:association-hints:${connection}:${site}`;
 const mac='02:11:22:33:44:55',ap='a4:f8:ff:30:67:e0',other='a4:f8:ff:32:d0:e9';
 const row=(apMac=ap,observedAt=Date.now())=>({mac,apMac,observedAt,ssid:'Guest',wlanId:'w1'});
 beforeAll(()=>{redis=new Redis(url!);m.get.mockImplementation((...args:any[])=>redis.get(...args as [string]));m.set.mockImplementation((...args:any[])=>redis.set(...args as [string,string]));m.eval.mockImplementation((...args:any[])=>redis.eval(...args as [string,number]));});
 beforeEach(async()=>{await redis.del(key);});
 afterAll(async()=>{await redis.del(key);redis.disconnect();});
 it('keeps concurrent AP updates, removes departed clients only from the completed AP, and preserves old observation time',async()=>{
  const old=row(other,Date.now()-30000);await publishAssociationHints(connection,site,[old]);
  await mergeAssociationHints(connection,site,ap,[row()]);
  let found=await readAssociationHints(connection,site,mac);expect(found).toContainEqual(old);expect(found).toHaveLength(2);
  await mergeAssociationHints(connection,site,ap,[]);expect(await readAssociationHints(connection,site,mac)).toEqual([old]);
  await redis.del(key);await Promise.all([mergeAssociationHints(connection,site,ap,[row()]),mergeAssociationHints(connection,site,other,[row(other)])]);
  expect((await readAssociationHints(connection,site,mac)).map(x=>x.apMac).sort()).toEqual([ap,other].sort());
 });
 it('ignores stale or foreign scope prior rows and strips untrusted forwarding or source fields',async()=>{
  await redis.set(key,JSON.stringify({version:1,connectionId:connection,site,rows:[row(other,Date.now()-60001)]}));
  await mergeAssociationHints(connection,site,ap,[{...row(),authorized:true,ip:'192.168.3.231'} as any,row(other)]);
  const found=await readAssociationHints(connection,site,mac);expect(found).toEqual([row(ap,found[0].observedAt)]);
  await redis.set(key,JSON.stringify({version:1,connectionId:connection,site:'foreign',rows:[row(other)]}));
  await mergeAssociationHints(connection,site,ap,[]);expect(await readAssociationHints(connection,site,mac)).toEqual([]);
 });
});
