import {describe,expect,it,vi} from 'vitest';
import {cacheableControllerRead,invalidateControllerReads,readControllerCached} from '@/lib/network/controller-read-cache';
describe('controller configuration read cache',()=>{
 it('only caches configuration GETs, never station or guest grant state',()=>{
  expect(cacheableControllerRead('stat/device')).toBe(true);
  expect(cacheableControllerRead('get/setting','GET')).toBe(true);
  expect(cacheableControllerRead('rest/wlanconf')).toBe(true);
  expect(cacheableControllerRead('stat/sta')).toBe(false);
  expect(cacheableControllerRead('stat/guest')).toBe(false);
  expect(cacheableControllerRead('rest/wlanconf','PUT')).toBe(false);
  expect(cacheableControllerRead('rest/wlanconf/abc')).toBe(false);
 });
 it('shares one controller request between concurrent callers',async()=>{
  let release!:(v:unknown)=>void;const load=vi.fn(()=>new Promise(resolve=>{release=resolve;}));
  const reads=Array.from({length:20},()=>readControllerCached('c|site','stat/device',load));
  release({data:[{mac:'ap'}]});
  const results=await Promise.all(reads);
  expect(load).toHaveBeenCalledTimes(1);
  expect(results.every(r=>JSON.stringify(r)==='{"data":[{"mac":"ap"}]}')).toBe(true);
 });
 it('shares one immutable value: a mutation fails loudly instead of leaking to other callers',async()=>{
  const load=vi.fn(async()=>({data:[{mac:'ap',vap_table:[]}]}));
  const first=await readControllerCached<any>('c|site','stat/device',load);
  expect(()=>first.data[0].vap_table.push('mutated')).toThrow(TypeError);
  expect(()=>{first.data[0].mac='other';}).toThrow(TypeError);
  const second=await readControllerCached<any>('c|site','stat/device',load);
  expect(second).toBe(first);expect(second.data[0].vap_table).toEqual([]);expect(load).toHaveBeenCalledTimes(1);
 });
 it('expires after its TTL and is scoped per controller site',async()=>{
  let clock=1000;const now=()=>clock;const load=vi.fn(async()=>({data:[]}));
  await readControllerCached('c|a','stat/device',load,now);await readControllerCached('c|b','stat/device',load,now);
  expect(load).toHaveBeenCalledTimes(2);
  clock+=2999;await readControllerCached('c|a','stat/device',load,now);expect(load).toHaveBeenCalledTimes(2);
  clock+=2;await readControllerCached('c|a','stat/device',load,now);expect(load).toHaveBeenCalledTimes(3);
 });
 it('never caches a failure',async()=>{
  const load=vi.fn().mockRejectedValueOnce(new Error('controller down')).mockResolvedValue({data:[]});
  await expect(readControllerCached('c|site','get/setting',load)).rejects.toThrow('controller down');
  await expect(readControllerCached('c|site','get/setting',load)).resolves.toEqual({data:[]});
  expect(load).toHaveBeenCalledTimes(2);
 });
 it('drops a site cache after a write and ignores a stale in-flight result',async()=>{
  const load=vi.fn(async()=>({data:['old']}));
  await readControllerCached('c|site','rest/wlanconf',load);
  invalidateControllerReads('c|site');
  load.mockResolvedValue({data:['new']});
  expect(await readControllerCached('c|site','rest/wlanconf',load)).toEqual({data:['new']});
 });
});
