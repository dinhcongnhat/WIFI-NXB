import {runCampaignHotspotTick} from './campaign-hotspot-worker';
/** Saving is durable before reconciliation; slow controller/DNS work continues in the worker. */
export async function campaignSaveSync():Promise<{siteReady:Record<string,boolean>;destinationReady?:Record<string,boolean>}|null>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  return (await Promise.race([
   Promise.resolve().then(()=>runCampaignHotspotTick()).catch(()=>null),
   new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),1500);}),
  ])) ?? null;
 }finally{if(timer)clearTimeout(timer);}
}
