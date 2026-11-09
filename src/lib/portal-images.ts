import type {SyntheticEvent} from 'react';

// Only public, local raster media: do not introduce a proxy for arbitrary URLs,
// signed requests, SVG, video, or animated GIFs.
function optimizable(src:string):boolean {
  return !src.includes('..') && (/^\/nxb-templates\/[a-zA-Z0-9_/-]+\.(?:jpe?g|png|webp|avif)$/i.test(src)
    || /^\/api\/media\/images\/[a-zA-Z0-9_/-]+\.(?:jpe?g|png|webp|avif)$/i.test(src));
}
function optimized(src:string,width:number):string {return `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=75`;}
export function portalImageSource(src:string,desktop=false):string {
  return optimizable(src)?optimized(src,desktop?1920:750):src;
}
export function portalImageProps(src:string,desktop=false,logo=false) {
  const local=optimizable(src);
  return {
    src:portalImageSource(src,desktop),
    srcSet:local?[384,640,750,1080,1920].map(width=>`${optimized(src,width)} ${width}w`).join(', '):undefined,
    sizes:local?(logo?'320px':'(min-width: 1024px) 1200px, 100vw'):undefined,
    decoding:'async' as const,
    onError:(event:SyntheticEvent<HTMLImageElement>)=>{
      const image=event.currentTarget;
      if(image.getAttribute('src')===src)return;
      image.removeAttribute('srcset');image.removeAttribute('sizes');image.setAttribute('src',src);
    },
  };
}
