import {afterEach,expect,it,vi} from 'vitest';
import {ApSshPool} from '@/lib/network/ap-ssh-pool';
afterEach(()=>vi.useRealTimers());
it('reuses transport exclusively, never gives one owned session to concurrent operations',async()=>{
 const pool=new ApSshPool<{id:number}>(),dispose=vi.fn();let id=0;const create=vi.fn(async()=>({id:++id}));
 const first=await pool.borrow('ap','credential-pin-v1',create,dispose),second=await pool.borrow('ap','credential-pin-v1',create,dispose);
 expect(first.value).not.toBe(second.value);await expect(pool.borrow('ap','credential-pin-v1',create,dispose)).rejects.toThrow('session limit');
 first.release();const third=await pool.borrow('ap','credential-pin-v1',create,dispose);expect(third.value).toBe(first.value);first.release(true);expect(dispose).not.toHaveBeenCalled();third.release();second.release();pool.close();
});
it.each(['password','pin','host','username'])('retires existing sessions when %s changes and cannot reuse old transport',async kind=>{
 const pool=new ApSshPool<object>(),dispose=vi.fn(),create=vi.fn(async()=>({}));const old=await pool.borrow('ap','v1',create,dispose);old.release();
 const current=await pool.borrow('ap',kind+'-v2',create,dispose);expect(current.value).not.toBe(old.value);expect(dispose).toHaveBeenCalledWith(old.value);current.release();pool.close();
});
it('rejects failed creation and sessions invalidated during authentication without leaking slots',async()=>{
 const pool=new ApSshPool<object>(),dispose=vi.fn();await expect(pool.borrow('ap','v1',async()=>{throw Error('auth failed');},dispose)).rejects.toThrow('auth failed');
 await expect(pool.borrow('ap','v1',async invalidate=>{invalidate();return {};},dispose)).rejects.toThrow('invalidated');
 const valid=await pool.borrow('ap','v1',async()=>({}),dispose);valid.release(true);expect(dispose).toHaveBeenCalledTimes(2);pool.close();
});
it('bounds idle sessions to 24 and evicts after 30 seconds, including restart close',async()=>{
 vi.useFakeTimers();const pool=new ApSshPool<object>(),dispose=vi.fn();for(let i=0;i<25;i++){const value=await pool.borrow('ap'+i,'v1',async()=>({}),dispose);value.release();}
 expect(dispose).toHaveBeenCalledTimes(1);await vi.advanceTimersByTimeAsync(30001);expect(dispose).toHaveBeenCalledTimes(25);
 const active=await pool.borrow('active','v1',async()=>({}),dispose);pool.close();expect(dispose).toHaveBeenCalledWith(active.value);active.release();
});
it('does not resurrect an in-flight old identity after credential rotation',async()=>{
 const pool=new ApSshPool<object>(),dispose=vi.fn();let finish!:(value:object)=>void;
 const pending=pool.borrow('ap','old',async()=>new Promise(resolve=>{finish=resolve;}),dispose).catch(error=>error.message);
 const next=await pool.borrow('ap','new',async()=>({new:true}),dispose);const previous={old:true};finish(previous);
 expect(await pending).toContain('invalidated');expect(dispose).toHaveBeenCalledWith(previous);next.release();pool.close();
});
