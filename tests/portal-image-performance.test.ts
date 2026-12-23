import {describe,it,expect} from 'vitest';
import {portalImageSource,portalImageProps} from '@/lib/portal-images';
describe('portal image delivery',()=>{
 it('uses the same-origin optimizer with bounded mobile and desktop widths',()=>{
  expect(portalImageSource('/nxb-templates/trien-lam-slide-1.jpg')).toBe('/_next/image?url=%2Fnxb-templates%2Ftrien-lam-slide-1.jpg&w=750&q=75');
  expect(portalImageSource('/api/media/images/book.jpg',true)).toContain('&w=1920&');
 });
 it.each(['https://example.com/a.jpg','//example.com/a.jpg','data:image/png;base64,AAAA','/api/connect','/api/media/videos/a.mp4','/nxb-templates/a.svg','/nxb-templates/../secret.jpg','/api/media/images/a.jpg?token=secret'])('does not proxy unsupported or external source %s',src=>expect(portalImageSource(src)).toBe(src));
 it('adds async decoding and responsive candidates for local images',()=>{const p=portalImageProps('/api/media/images/book.jpg');expect(p.decoding).toBe('async');expect(p.srcSet).toContain('640w');expect(p.srcSet).toContain('1080w');expect(p.sizes).toContain('100vw');});
 it('does not override external image sources',()=>expect(portalImageProps('https://example.com/a.jpg').srcSet).toBeUndefined());
 it('restores original image once if the optimizer cannot serve it',()=>{const p=portalImageProps('/api/media/images/a.jpg');const attrs=new Map([['src',p.src],['srcset',p.srcSet]]);const img={getAttribute:(k:string)=>attrs.get(k),removeAttribute:(k:string)=>attrs.delete(k),setAttribute:(k:string,v:string)=>attrs.set(k,v)};p.onError?.({currentTarget:img} as any);expect(attrs.get('src')).toBe('/api/media/images/a.jpg');expect(attrs.has('srcset')).toBe(false);});
});

import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {RenderElement} from '@/components/renderer/PortalRenderer';
it('keeps inactive slider image sources out of the initial response',()=>{
 const html=renderToStaticMarkup(createElement(RenderElement,{element:{id:'slider',type:'image_slider',enabled:true,images:[{src:'/nxb-templates/trien-lam-hero.jpg'},{src:'/nxb-templates/trien-lam-slide-2.jpg'},{src:'/nxb-templates/trien-lam-slide-3.jpg'}]} as any,params:{}}));
 const tags=html.match(/<img\b[^>]*>/g)!;expect(tags).toHaveLength(3);expect(tags[0]).toContain('/_next/image');expect(tags[1]).not.toContain('src=');expect(tags[2]).not.toContain('src=');
});
import FlowGate from '@/components/renderer/FlowGate';
it('also optimizes the announcement image shown before the landing page',()=>{
 const html=renderToStaticMarkup(createElement(FlowGate,{element:{id:'notice',type:'announcement',enabled:true,title:'Welcome',imageUrl:'/nxb-templates/trien-lam-hero-portrait.jpg'} as any,screen:'announcement',mode:'live',params:{},isDesktop:false,outcome:'success',onDone:()=>{},onResult:()=>{}}));
 expect(html).toContain('src="/_next/image?');expect(html).not.toContain('src="/nxb-templates/');
});

it('loads unpublished editor images directly with the browser session', () => {
  const src = '/api/media/images/book.jpg';
  const html = renderToStaticMarkup(createElement(RenderElement, {
    element: { id: 'draft', type: 'image', enabled: true, src } as any,
    params: {}, isPreview: true,
  }));
  expect(html).toContain('src="' + src + '"');
  expect(html).not.toContain('/_next/image');
});
