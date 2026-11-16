import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect,vi} from 'vitest';
import {portalSectionHeight} from '../src/lib/portal-layout';
import {portalVideoAsset,suspendPortalVideos} from '../src/lib/portal-video';
import {portalConnectPercent} from '../src/lib/portal-progress';
import {createDocument,createNode,createSection} from '../src/lib/template-document';
import DocumentRenderer from '../src/components/renderer/DocumentRenderer';
import {portalGrantResponse} from '../src/lib/network/portal-grant-response';
import {NextRequest} from 'next/server';
const source='/api/media/videos/2026/11/10/98be62b0-ba93-4a4a-b426-f80be707b96a-gemini-generated-video-2bb4abc9.mp4';
describe('video Portal performance and geometry',()=>{
 it('selects an immutable light rendition and poster without changing unknown uploads',()=>{
  expect(portalVideoAsset(source)).toEqual({src:'/portal-video/nxb-introduction-v1.mp4',poster:'/portal-video/nxb-introduction-v1.webp'});
  expect(portalVideoAsset('/api/media/videos/new.mp4')).toEqual({src:'/api/media/videos/new.mp4',poster:''});
 });
 it('fits deleted freeform workspace to visible content while retaining the editor workspace',()=>{
  const section=createSection({width:390,height:844},'freeform');section.height=1600;
  const button=createNode('connect_button');button.layout.y=750;button.layout.height=67;section.nodes=[button];
  expect(portalSectionHeight(section)).toBe(841);expect(portalSectionHeight(section,true)).toBe(1600);expect(section.height).toBe(1600);
  const hidden=createNode('image');hidden.hidden=true;hidden.layout.y=5000;section.nodes.push(hidden);expect(portalSectionHeight(section)).toBe(841);
 });
 it('constrains auto video to its designed height and eagerly exposes a poster',()=>{
  const doc=createDocument(),node=createNode('video');Object.assign(node.element,{src:source,aspectRatio:'auto',autoplay:true,muted:true});node.layout.height=618;doc.variants.mobile.sections[0].nodes=[node];
  const html=renderToStaticMarkup(React.createElement(DocumentRenderer,{document:doc,variant:'mobile',mode:'live'}));
  expect(html).toContain('max-height:618px');expect(html).toContain('src="/portal-video/nxb-introduction-v1.mp4"');expect(html).toContain('poster="/portal-video/nxb-introduction-v1.webp"');
  expect((node.element as any).frameHeight).toBeUndefined();
 });
 it('releases media transport for connection and restores once on retry',()=>{
  const attrs=new Map([['src',source]]);const video:any={readyState:0,currentTime:0,paused:false,preload:'metadata',getAttribute:(k:string)=>attrs.get(k)||null,removeAttribute:(k:string)=>attrs.delete(k),pause:vi.fn(),load:vi.fn(),play:vi.fn(async()=>{}),set src(v:string){attrs.set('src',v);}};
  const resume=suspendPortalVideos({querySelectorAll:()=>[video]} as any);expect(video.pause).toHaveBeenCalledOnce();expect(video.load).toHaveBeenCalledOnce();expect(attrs.has('src')).toBe(false);
  resume();resume();expect(attrs.get('src')).toBe(source);expect(video.play).toHaveBeenCalledOnce();
 });
 it('moves estimated feedback promptly while reserving completion for verified handoff',()=>{
  expect(portalConnectPercent(0)).toBe(88);expect(portalConnectPercent(0,'granting')).toBe(96);expect(portalConnectPercent(100000,'confirming')).toBe(98);
 });
 it('advertises a read-only ready handoff without changing the success JSON contract',async()=>{
  const response=portalGrantResponse(new NextRequest('https://wifi.nxbctqg.net/api/connect',{headers:{accept:'application/json'}}),{id:'ready-123',state:'ready',redirectUrl:'https://stbook.vn/'});
  expect(response.headers.get('X-Portal-Status-Url')).toBe('/api/connect/status?attemptId=ready-123');
  expect(await response.json()).toEqual({success:true,data:{authorized:true,redirectUrl:'https://stbook.vn/'}});
 });
});
