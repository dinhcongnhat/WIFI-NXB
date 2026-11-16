/** Immutable viewing renditions; the uploaded source and saved template stay intact. */
const renditions: Record<string,{src:string;poster:string}> = {
  '/nxb-templates/video-nxb-landscape.mp4': {src:'/portal-video/nxb-landscape-v1.mp4',poster:'/portal-video/nxb-landscape-v1.webp'},
  '/nxb-templates/video-nxb-portrait.mp4': {src:'/portal-video/nxb-portrait-v1.mp4',poster:'/portal-video/nxb-portrait-v1.webp'},
  '/api/media/videos/2026/11/10/98be62b0-ba93-4a4a-b426-f80be707b96a-gemini-generated-video-2bb4abc9.mp4': {
    src:'/portal-video/nxb-introduction-v1.mp4',poster:'/portal-video/nxb-introduction-v1.webp',
  },
};
export function portalVideoAsset(src:string){return renditions[src]||{src,poster:''};}

/** Release media transport while the captive browser verifies/navigates WiFi. */
export function suspendPortalVideos(root:Element|null):()=>void {
 const restore:Array<()=>void>=[];
 for(const video of Array.from(root?.querySelectorAll('video')||[])) {
  const src=video.getAttribute('src');if(!src)continue;
  const preload=video.preload,poster=video.getAttribute('poster'),time=video.currentTime,playing=!video.paused;
  try {
   if(video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0){
    const canvas=document.createElement('canvas');canvas.width=Math.min(384,video.videoWidth);canvas.height=Math.max(1,Math.round(canvas.width*video.videoHeight/video.videoWidth));
    canvas.getContext('2d')?.drawImage(video,0,0,canvas.width,canvas.height);video.poster=canvas.toDataURL('image/jpeg',0.7);
   }
  } catch {} // Cross-origin media still pauses; capturing a poster is optional.
  video.pause();video.preload='none';video.removeAttribute('src');video.load();
  restore.push(()=>{
   video.preload=preload;if(poster===null)video.removeAttribute('poster');else video.poster=poster;
   video.src=src;
   if(time>0)video.addEventListener('loadedmetadata',()=>{try{video.currentTime=time;}catch{}},{once:true});
   if(playing)void video.play().catch(()=>{});
  });
 }
 let restored=false;return ()=>{if(restored)return;restored=true;for(const resume of restore)resume();};
}
