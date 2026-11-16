import {describe,it,expect} from 'vitest';
import {readConnectCountdown,countdownLabel,validateConnectCountdown} from '@/lib/connect-countdown';
import {clone,createDocument,createNode,validateDocument} from '@/lib/template-document';
import {normalizeDraft} from '@/lib/template-publishing';
import {syncDeviceChanges} from '@/lib/cms/device-sync';
import {publishedCountdownAllowed} from '@/lib/portal-countdown-policy';
describe('connect advertising countdown configuration',()=>{
 it('keeps existing buttons opt-in and defaults an enabled countdown to five seconds',()=>{
  expect(readConnectCountdown({})).toEqual({enabled:false,seconds:5,text:'Bỏ qua quảng cáo sau {seconds}s'});
  expect(readConnectCountdown({countdownEnabled:true}).seconds).toBe(5);
  expect(readConnectCountdown({countdownEnabled:'true'}).enabled).toBe(false);
 });
 it('formats custom countdown text and keeps the remaining time visible',()=>{
  expect(countdownLabel('Bỏ qua sau {seconds}s',4)).toBe('Bỏ qua sau 4s');
  expect(countdownLabel('Xem ưu đãi',3)).toBe('Xem ưu đãi (3s)');
 });
 it.each([0,-1,301,2.5,NaN,'5'])('rejects invalid countdown seconds %s instead of publishing a broken timer',seconds=>{
  expect(validateConnectCountdown({countdownEnabled:true,countdownSeconds:seconds})).not.toHaveLength(0);
 });
 it('retains countdown settings in drafts and synchronizes content without changing device layout',()=>{
  const before=createDocument();
  for(const device of ['mobile','tablet','desktop'] as const){const node=createNode('connect_button');node.name='Kết nối';before.variants[device].sections[0].nodes=[node];}
  const after=clone(before),target=clone(after.variants.desktop.sections[0].nodes[0]);
  Object.assign(after.variants.mobile.sections[0].nodes[0].element,{countdownEnabled:true,countdownSeconds:8,countdownText:'Chờ {seconds} giây'});
  syncDeviceChanges(before,after,'mobile','content');
  expect(after.variants.desktop.sections[0].nodes[0].element).toMatchObject({countdownEnabled:true,countdownSeconds:8,countdownText:'Chờ {seconds} giây'});
  expect(after.variants.desktop.sections[0].nodes[0].layout).toEqual(target.layout);
  expect(normalizeDraft(after)).toEqual(after);
 });
 it('blocks malformed countdown configuration at both draft admission and publish validation',()=>{
  const doc=createDocument();Object.assign(doc.variants.mobile.sections[0].nodes[0].element,{type:'connect_button',countdownEnabled:true,countdownSeconds:0});
  expect(()=>normalizeDraft(doc)).toThrow();
  expect(validateDocument(doc).some(issue=>issue.severity==='error'&&issue.message.includes('đếm ngược'))).toBe(true);
 });
 it('admits preparation only for a visible enabled countdown in the signed device layout',()=>{
  const doc=createDocument(),button=createNode('connect_button'),parent=createNode('container');Object.assign(button.element,{countdownEnabled:true});parent.children=[button];doc.variants.mobile.sections[0].nodes=[parent];
  expect(publishedCountdownAllowed(doc,'mobile',button.element.id)).toBe(true);expect(publishedCountdownAllowed(doc,'desktop',button.element.id)).toBe(false);
  parent.hidden=true;expect(publishedCountdownAllowed(doc,'mobile',button.element.id)).toBe(false);parent.hidden=false;
  parent.element.enabled=false;expect(publishedCountdownAllowed(doc,'mobile',button.element.id)).toBe(false);
 });
});
