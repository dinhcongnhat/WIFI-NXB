import {expect,it} from 'vitest';
import {FairApProbeCursor} from '@/lib/network/ap-observer-fairness';
it('visits every radio and station despite the newest stations remaining first',()=>{
 const cursor=new FairApProbeCursor();const rows=Array.from({length:37},(_,i)=>`vap${i%2}|${String(i).padStart(3,'0')}`);
 const seen=new Set<string>();for(let tick=0;tick<4;tick++)cursor.take('ap',rows,12).forEach(k=>seen.add(k));
 expect(seen.size).toBe(37);
});
it('continues fairly after the previous station departs and separates AP cursors',()=>{
 const cursor=new FairApProbeCursor();expect(cursor.take('a',['c','a','b'],1)).toEqual(['a']);
 expect(cursor.take('a',['b','c'],1)).toEqual(['b']);expect(cursor.take('b',['a','b','c'],1)).toEqual(['a']);
});
