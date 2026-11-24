/** Dependency-free registry so tests can reset process-wide caches without importing their modules. */
const resets=new Set<()=>void>();
export function registerSharedCacheReset(reset:()=>void):void{resets.add(reset);}
export function resetSharedCaches():void{for(const reset of resets)reset();}
