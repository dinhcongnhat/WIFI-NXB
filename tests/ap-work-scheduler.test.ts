import {expect,it} from 'vitest';
import {ApWorkScheduler} from '@/lib/network/ap-work-scheduler';
it('reserves eight slots for interactive work and prioritizes its queue',async()=>{
 const scheduler=new ApWorkScheduler();const releases:Array<()=>void>=[];
 for(let i=0;i<4;i++)releases.push(await scheduler.acquire(`bg${i}`,'background','read'));
 let fifth=false;const background=scheduler.acquire('bg5','background','read').then(r=>{fifth=true;return r;});
 const foreground=await Promise.all(Array.from({length:8},(_,i)=>scheduler.acquire(`fg${i}`,'interactive','read')));
 expect(fifth).toBe(false);foreground.forEach(r=>r());expect(fifth).toBe(false);
 releases.shift()!();const release=await background;expect(fifth).toBe(true);release();releases.forEach(r=>r());
});
it('allows two reads per AP, serializes writes against reads, and releases on timeout',async()=>{
 const scheduler=new ApWorkScheduler();const first=await scheduler.acquire('ap','interactive','read'),second=await scheduler.acquire('ap','interactive','read');
 let wrote=false;const writer=scheduler.acquire('ap','interactive','write').then(r=>{wrote=true;return r;});
 first();await Promise.resolve();expect(wrote).toBe(false);second();const release=await writer;expect(wrote).toBe(true);
 await expect(scheduler.acquire('ap','interactive','read',5)).rejects.toThrow('queue deadline');
 release();const next=await scheduler.acquire('ap','interactive','read');next();next();
});
