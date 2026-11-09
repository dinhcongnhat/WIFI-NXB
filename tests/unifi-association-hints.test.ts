import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({get:vi.fn(),set:vi.fn()}));
vi.mock('@/lib/redis',()=>({redis:m}));
import {publishAssociationHints,readAssociationHints} from '@/lib/network/unifi-association-hints';
const now=Date.UTC(2026,10,9,2,25),hint={mac:'0a:21:e7:bd:7c:63',apMac:'a4:f8:ff:30:67:e0',ssid:'Guest',wlanId:'w1',observedAt:now,uptime:5};
beforeEach(()=>{vi.resetAllMocks();vi.useFakeTimers();vi.setSystemTime(now);m.set.mockResolvedValue('OK');});
afterEach(()=>vi.useRealTimers());
it('stores scoped AP location hints without caching authorization or DHCP identity',async()=>{
 await publishAssociationHints('c','s',[{...hint,authorized:true,ip:'192.168.3.92'} as any]);
 const [key,json,mode,ttl]=m.set.mock.calls[0];expect(key).toBe('unifi:association-hints:c:s');expect(mode).toBe('EX');expect(ttl).toBeLessThanOrEqual(60);
 const saved=JSON.parse(json);expect(saved.rows[0]).toEqual(hint);expect(saved.rows[0].authorized).toBeUndefined();
 m.get.mockResolvedValue(json);expect(await readAssociationHints('c','s',hint.mac)).toEqual([hint]);expect(await readAssociationHints('c','s','02:3e:ec:80:50:38')).toEqual([]);
});
it('ignores stale, future, malformed and foreign-site hints and tolerates an unavailable index',async()=>{
 await publishAssociationHints('c','s',[hint]);const saved=JSON.parse(m.set.mock.calls[0][1]);
 for(const alter of [(v:any)=>v.site='other',(v:any)=>v.rows[0].observedAt=now-60001,(v:any)=>v.rows[0].observedAt=now+6000,(v:any)=>v.rows[0].apMac='bad',(v:any)=>v.version=2]){const value=structuredClone(saved);alter(value);m.get.mockResolvedValue(JSON.stringify(value));expect(await readAssociationHints('c','s',hint.mac)).toEqual([]);}
 m.get.mockRejectedValue(Error('offline'));expect(await readAssociationHints('c','s',hint.mac)).toEqual([]);
});
it('keeps AP candidates distinct so the request must resolve real overlap with fresh evidence',async()=>{
 await publishAssociationHints('c','s',[hint,{...hint,apMac:'a4:f8:ff:32:d0:e9',uptime:900}]);m.get.mockResolvedValue(m.set.mock.calls[0][1]);expect(await readAssociationHints('c','s',hint.mac)).toHaveLength(2);
});
