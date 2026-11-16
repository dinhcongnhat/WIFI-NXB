import {describe,it,expect} from 'vitest';
import {validateCampaignRedirectPolicy,selectCampaignRedirect} from '@/lib/campaign-redirect-policy';
const rotation={version:1,mode:'rotation',targets:[{id:'one',url:'one.example'},{id:'two',url:'https://two.example'}]};
describe('campaign redirect policies',()=>{
 it('normalizes URLs and rotates in sequential successful session order',()=>{
  const policy=validateCampaignRedirectPolicy(rotation)!;
  expect([0,1,2,3].map(n=>selectCampaignRedirect(policy,n,new Date(), 'https://fallback.example'))).toEqual(['https://one.example/','https://two.example/','https://one.example/','https://two.example/']);
 });
 it.each([
  {...rotation,targets:Array.from({length:4},(_,i)=>({id:String(i),url:'https://example.org'}))},
  {...rotation,targets:[]}, {...rotation,targets:[{id:'a',url:'https://example.org',startTime:'08:00',endTime:'12:00'}]}, {...rotation,targets:[{id:'one',url:'javascript:alert(1)'}]},
  {...rotation,targets:[{id:'one',url:'https://user:pass@example.org'}]},
  {...rotation,targets:[{id:'one',url:'https://example.org'},{id:'one',url:'https://example.net'}]},
  {version:1,mode:'schedule',targets:[{id:'a',url:'a.example',startTime:'08:00',endTime:'13:00'},{id:'b',url:'b.example',startTime:'12:00',endTime:'18:00'}]},
  {version:1,mode:'schedule',targets:[{id:'a',url:'a.example',startTime:'24:00',endTime:'12:00'}]},
 ])('rejects invalid policies %#',value=>expect(()=>validateCampaignRedirectPolicy(value)).toThrow());
 it('uses Vietnam time, end-exclusive windows and fallback outside windows',()=>{
  const policy=validateCampaignRedirectPolicy({version:1,mode:'schedule',targets:[{id:'am',url:'am.example',startTime:'06:00',endTime:'12:00'},{id:'pm',url:'pm.example',startTime:'12:00',endTime:'18:00'}]})!;
  expect(selectCampaignRedirect(policy,0,new Date('2026-11-10T00:00:00Z'),'fallback')).toBe('https://am.example/');
  expect(selectCampaignRedirect(policy,0,new Date('2026-11-10T05:00:00Z'),'fallback')).toBe('https://pm.example/');
  expect(selectCampaignRedirect(policy,0,new Date('2026-11-10T11:00:00Z'),'fallback')).toBe('https://am.example/');
 });
 it('supports overnight windows and rejects overlapping midnight ranges',()=>{
  const policy=validateCampaignRedirectPolicy({version:1,mode:'schedule',targets:[{id:'night',url:'night.example',startTime:'22:00',endTime:'06:00'}]})!;
  expect(selectCampaignRedirect(policy,0,new Date('2026-11-10T18:00:00Z'),'fallback')).toBe('https://night.example/');
  expect(()=>validateCampaignRedirectPolicy({...policy,targets:[...policy.targets,{id:'early',url:'early.example',startTime:'05:00',endTime:'07:00'}]})).toThrow();
 });
 it('accepts clearing a policy for legacy redirect behavior',()=>expect(validateCampaignRedirectPolicy(null)).toBeNull());
});
