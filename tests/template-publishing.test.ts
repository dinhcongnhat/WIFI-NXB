import {describe,expect,it} from 'vitest';
import {normalizeDraft,normalizeStoredMedia} from '@/lib/template-publishing';
describe('F-c388efc1df bounded layout normalization',()=>{
  const deep=(n:number)=>{let v:any={type:'page',children:[]};for(let i=0;i<n;i++)v={type:'page',children:[v]};return v;};
  it('rejects an over-nested draft on write, including legacy drafts without schemaVersion',()=>{
    expect(()=>normalizeDraft(deep(20000))).toThrow(/too deeply nested/);
  });
  it('never overflows the stack on read of a hostile stored row',()=>{
    const row=deep(20000);
    expect(()=>normalizeStoredMedia(row)).not.toThrow();
    expect(normalizeStoredMedia(row)).toBe(row);
  });
  it('still normalizes ordinary documents',()=>{
    expect(normalizeStoredMedia({a:[{kind:'external',url:'/api/media/images/a.png'}]})).toEqual({a:[{kind:'object',key:'images/a.png'}]});
  });
});
