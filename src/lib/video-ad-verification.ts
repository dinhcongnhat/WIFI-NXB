import {createHash} from 'node:crypto';
import {redis} from '@/lib/redis';
import {flowNode,isTemplateDocumentV2,type DeviceVariant} from '@/lib/template-document';

/** The signed token includes the published revision, device and current Reset epoch. */
function waitKey(session:string){return `video-wait:${createHash('sha256').update(session).digest('hex')}`;}
export function publishedVideoWaitSeconds(layout:unknown,device:DeviceVariant):number{
 const legacy=layout as {elements?:Array<{type:string;enabled?:boolean;hidden?:boolean;skipAfter?:number}>;children?:Array<{type:string;enabled?:boolean;hidden?:boolean;skipAfter?:number;props?:{enabled?:boolean;skipAfter?:number}}>};
 const child=legacy?.children?.find(el=>el.type==='video_gate'&&!el.hidden&&el.enabled!==false&&el.props?.enabled!==false);
 const gate=isTemplateDocumentV2(layout)?flowNode(layout.variants[device],'video_gate')?.element:
  legacy?.elements?.find(el=>el.type==='video_gate'&&!el.hidden&&el.enabled!==false)??(child?.props?{...child,...child.props}:child);
 const seconds=(gate as {skipAfter?:unknown}|undefined)?.skipAfter;
 return typeof seconds==='number'&&Number.isFinite(seconds)&&seconds>=0?Math.ceil(seconds):5;
}
/** NX prevents StrictMode, reloads or retries from moving an existing deadline. */
export async function startVideoWait(session:string,seconds:number,now=Date.now()):Promise<number>{
 await redis.set(waitKey(session),String(now),'EX',Math.max(3600,Math.ceil(seconds)+300),'NX');
 return remainingVideoWait(session,seconds,now);
}
export async function remainingVideoWait(session:string,seconds:number,now=Date.now()):Promise<number>{
 const value=await redis.get(waitKey(session));
 if(value===null)return seconds*1000||1;
 const started=Number(value);
 if(!Number.isFinite(started)||started>now)return seconds*1000||1;
 return Math.max(0,started+seconds*1000-now);
}
