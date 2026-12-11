import {afterEach,expect,it,vi} from 'vitest';
import {ApWorkScheduler,apWorkLimits} from '@/lib/network/ap-work-scheduler';
const legacy={active:12,background:4,readsPerAp:2};
afterEach(()=>vi.unstubAllEnvs());
it('reserves eight slots for interactive work and prioritizes its queue',async()=>{
 const scheduler=new ApWorkScheduler(legacy);const releases:Array<()=>void>=[];
 for(let i=0;i<4;i++)releases.push(await scheduler.acquire(`bg${i}`,'background','read'));
 let fifth=false;const background=scheduler.acquire('bg5','background','read').then(r=>{fifth=true;return r;});
 const foreground=await Promise.all(Array.from({length:8},(_,i)=>scheduler.acquire(`fg${i}`,'interactive','read')));
 expect(fifth).toBe(false);foreground.forEach(r=>r());expect(fifth).toBe(false);
 releases.shift()!();const release=await background;expect(fifth).toBe(true);release();releases.forEach(r=>r());
});
it('allows two reads per AP, serializes writes against reads, and releases on timeout',async()=>{
 const scheduler=new ApWorkScheduler(legacy);const first=await scheduler.acquire('ap','interactive','read'),second=await scheduler.acquire('ap','interactive','read');
 let wrote=false;const writer=scheduler.acquire('ap','interactive','write').then(r=>{wrote=true;return r;});
 first();await Promise.resolve();expect(wrote).toBe(false);second();const release=await writer;expect(wrote).toBe(true);
 await expect(scheduler.acquire('ap','interactive','read',5)).rejects.toThrow('queue deadline');
 release();const next=await scheduler.acquire('ap','interactive','read');next();next();
});
it('defaults to 32 active slots and eight reads per AP, configurable within bounds',()=>{
 expect(apWorkLimits()).toEqual({active:32,background:4,readsPerAp:8});
 vi.stubEnv('UNIFI_AP_SSH_MAX_ACTIVE','32');vi.stubEnv('UNIFI_AP_SSH_MAX_READS_PER_AP','3');vi.stubEnv('UNIFI_AP_SSH_MAX_BACKGROUND','6');
 expect(apWorkLimits()).toEqual({active:32,background:6,readsPerAp:3});
 vi.stubEnv('UNIFI_AP_SSH_MAX_ACTIVE','1000');vi.stubEnv('UNIFI_AP_SSH_MAX_READS_PER_AP','0');
 expect(apWorkLimits()).toMatchObject({active:32,readsPerAp:8});
});
it('admits four concurrent reads on one AP and still keeps writes exclusive',async()=>{
 const scheduler=new ApWorkScheduler({active:24,background:4,readsPerAp:4});
 const reads=await Promise.all(Array.from({length:4},()=>scheduler.acquire('ap','interactive','read')));
 await expect(scheduler.acquire('ap','interactive','read',5)).rejects.toThrow('queue deadline');
 let wrote=false;const writer=scheduler.acquire('ap','interactive','write').then(r=>{wrote=true;return r;});
 reads.slice(0,3).forEach(r=>r());await Promise.resolve();expect(wrote).toBe(false);
 reads[3]();(await writer)();expect(wrote).toBe(true);
});
it('holds new reads behind a waiting revocation write on the same AP (F-b45d1d24bf)',async()=>{
 const scheduler=new ApWorkScheduler({active:32,background:4,readsPerAp:8});
 const firstRead=await scheduler.acquire('ap','interactive','read');
 const order:string[]=[];
 const write=scheduler.acquire('ap','interactive','write').then(release=>{order.push('write');return release;});
 const laterRead=scheduler.acquire('ap','interactive','read').then(release=>{order.push('read');return release;});
 const otherAp=await scheduler.acquire('other','interactive','read');
 await new Promise(resolve=>setTimeout(resolve,10));
 expect(order).toEqual([]);
 firstRead();
 (await write)();
 (await laterRead)();
 expect(order).toEqual(['write','read']);
 otherAp();
});
