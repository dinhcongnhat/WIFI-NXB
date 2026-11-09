/** The discovery API authenticates the transport identity; never copy query identity here. */
export function discoveredPortalUrl(payload:unknown,origin:string):string|null{
 if(!payload||typeof payload!=='object')return null;
 const p=payload as Record<string,unknown>;
 if(typeof p.captive!=='boolean'||typeof p['user-portal-url']!=='string'||p['user-portal-url'].length>4096)return null;
 try{const base=new URL(origin),url=new URL(p['user-portal-url']);
  if(base.protocol!=='https:'||url.protocol!=='https:'||url.origin!==base.origin||url.username||url.password||url.pathname!=='/portal'||url.hash)return null;
  return url.pathname+url.search;
 }catch{return null;}
}
