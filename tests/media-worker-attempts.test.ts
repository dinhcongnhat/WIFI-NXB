import { describe, expect, it, vi } from 'vitest';
const m=vi.hoisted(()=>({job:null as any,jobUpdates:[] as any[],sessionUpdates:[] as any[]}));
vi.mock('@/lib/prisma',()=>({prisma:{$transaction:(fn:any)=>fn({$queryRaw:async()=>m.job?[m.job]:[],mediaProcessingJob:{update:async({data}:any)=>{m.jobUpdates.push(data);return {...m.job,...data};}},mediaUploadSession:{updateMany:async({data}:any)=>{m.sessionUpdates.push(data);return {count:1};}}})}}));
vi.mock('@/lib/minio',()=>({s3Client:{send:vi.fn()},BUCKET:'b'}));
vi.mock('@/lib/media-normalization',()=>({normalizeMediaFile:vi.fn()}));
vi.mock('@/lib/media-folders',()=>({assignMediaToFolder:vi.fn()}));
import { claimMediaJob } from '@/lib/media-worker';
describe('media job retry cap (audit F-154ca97439)',()=>{
  it('fails a job whose lease expired three times instead of re-claiming it',async()=>{
    m.job={id:'j',sessionId:'s',status:'processing',attempts:3};m.jobUpdates=[];m.sessionUpdates=[];
    expect(await claimMediaJob('w')).toBeNull();
    expect(m.jobUpdates[0]).toMatchObject({status:'failed'});expect(m.sessionUpdates[0]).toMatchObject({status:'failed'});
  });
  it('still re-claims an expired lease below the cap',async()=>{
    m.job={id:'j',sessionId:'s',status:'processing',attempts:2};m.jobUpdates=[];m.sessionUpdates=[];
    expect(await claimMediaJob('w')).toMatchObject({status:'processing'});
  });
});
