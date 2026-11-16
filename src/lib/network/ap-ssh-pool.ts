type Entry<T>={scope:string;identity:string;value?:T;active:boolean;invalid:boolean;owner:symbol;idleAt:number;timer?:ReturnType<typeof setTimeout>;dispose:(value:T)=>void};
export interface ApSshBorrow<T> {value:T;release:(discard?:boolean)=>void}
/** Transports only. Each borrower must reload the pin and attest AP/radio/forwarding independently. */
export class ApSshPool<T> {
 private entries=new Set<Entry<T>>();
 async borrow(scope:string,identity:string,create:(invalidate:()=>void)=>Promise<T>,dispose:(value:T)=>void):Promise<ApSshBorrow<T>>{
  for(const entry of this.entries)if(entry.scope===scope&&entry.identity!==identity)this.remove(entry);
  let entry=Array.from(this.entries).find(item=>item.scope===scope&&item.identity===identity&&!item.active&&!item.invalid);
  if(entry){if(entry.timer)clearTimeout(entry.timer);entry.active=true;entry.owner=Symbol();}
  else{
   if(Array.from(this.entries).filter(item=>item.scope===scope).length>=2)throw Error('AP SSH session limit reached');
   entry={scope,identity,active:true,invalid:false,owner:Symbol(),idleAt:0,dispose};this.entries.add(entry);const creating=entry;
   try{const value=await create(()=>this.remove(creating));if(creating.invalid){dispose(value);throw Error('AP SSH session invalidated during authentication');}creating.value=value;}
   catch(error){this.remove(creating);throw error;}
  }
  const current=entry,owner=current.owner;
  return {value:current.value!,release:(discard=false)=>{
   if(current.invalid||current.owner!==owner||!current.active)return;
   if(discard){this.remove(current);return;}current.active=false;current.idleAt=Date.now();
   current.timer=setTimeout(()=>this.remove(current),30000);current.timer.unref?.();
   const idle=Array.from(this.entries).filter(item=>!item.active).sort((a,b)=>a.idleAt-b.idleAt);while(idle.length>24)this.remove(idle.shift()!);
  }};
 }
 close(){for(const entry of this.entries)this.remove(entry);}
 private remove(entry:Entry<T>){if(entry.invalid)return;entry.invalid=true;this.entries.delete(entry);if(entry.timer)clearTimeout(entry.timer);if(entry.value!==undefined)entry.dispose(entry.value);}
}
