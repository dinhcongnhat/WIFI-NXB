/** Lexical continuation remains fair when stations arrive/depart between scans. Locations only. */
export class FairApProbeCursor {
 private cursors=new Map<string,{last:string;at:number}>();
 take(ap:string,keys:string[],limit:number,now=Date.now()):string[]{
  for(const [key,value] of this.cursors)if(value.at<now-3600000)this.cursors.delete(key);
  if(!this.cursors.has(ap)&&this.cursors.size>=1024)this.cursors.delete(this.cursors.keys().next().value!);
  const ordered=Array.from(new Set(keys)).sort(),previous=this.cursors.get(ap)?.last;
  const after=previous===undefined?0:ordered.findIndex(key=>key>previous),start=after<0?0:after;
  const selected=ordered.slice(start).concat(ordered.slice(0,start)).slice(0,Math.max(0,Math.min(12,limit)));
  if(selected.length)this.cursors.set(ap,{last:selected[selected.length-1],at:now});return selected;
 }
}
export const fairApProbeCursor=new FairApProbeCursor();
