import {afterEach,expect,it,vi} from 'vitest';
import {acquireDistributedApWork} from '@/lib/network/ap-distributed-admission';
afterEach(()=>vi.useRealTimers());
it('fails closed when Redis is unavailable and never returns a release permission',async()=>{
 const evaluate=vi.fn().mockRejectedValue(Error('Redis down'));
 await expect(acquireDistributedApWork('ap','interactive','read',1000,evaluate)).rejects.toThrow('Redis down');
 expect(evaluate).toHaveBeenCalledOnce();
});
it('waits for global admission, uses unique ownership, and releases only its token',async()=>{
 vi.useFakeTimers();const evaluate=vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(1).mockResolvedValue(1);
 let granted=false;const pending=acquireDistributedApWork('ap','background','read',1000,evaluate).then(release=>{granted=true;return release;});
 await vi.advanceTimersByTimeAsync(24);expect(granted).toBe(false);await vi.advanceTimersByTimeAsync(26);const release=await pending;
 const first=evaluate.mock.calls[0],second=evaluate.mock.calls[1];expect(first.slice(1,6)).toEqual(second.slice(1,6));
 await release();const last=evaluate.mock.calls[2];expect(last[6]).toBe(first[6]);expect(evaluate).toHaveBeenCalledTimes(3);
});
it('stops a full global queue within its deadline',async()=>{
 vi.useFakeTimers();const evaluate=vi.fn().mockResolvedValue(0);const task=acquireDistributedApWork('ap','interactive','write',100,evaluate).catch(error=>error.message);
 await vi.advanceTimersByTimeAsync(101);expect(await task).toContain('queue deadline');
});
it('passes the configured limits to the Redis admission script',async()=>{
 const evaluate=vi.fn().mockResolvedValue(1);
 const release=await acquireDistributedApWork('ap','interactive','read',1000,evaluate,{active:24,background:4,readsPerAp:4});
 expect(evaluate.mock.calls[0].slice(7)).toEqual(['interactive','read',24,4,4]);await release();
});
