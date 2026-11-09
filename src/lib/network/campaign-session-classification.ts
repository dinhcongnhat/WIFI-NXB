export interface SessionClassificationEvidence {
 now:number;campaignExists:boolean;scopeOwned:boolean;sourceFresh:boolean;stationPresent:boolean;nativeGrantPresent:boolean;
}
/** Reporting only: this never deletes a ledger row, changes access, or waives AP cleanup. */
export function classifyObsoleteSession(value:unknown,evidence:SessionClassificationEvidence):{classification:'historical-unowned'|'current-or-unverified';cleanupPending:boolean}{
 const session=value as {authorizedAt?:number;expiresAt?:number;state?:string;cachePending?:unknown[]}|null;
 const cleanupPending=Array.isArray(session?.cachePending)&&session.cachePending.length>0;
 const old=typeof session?.authorizedAt==='number'&&Number.isFinite(session.authorizedAt)&&session.authorizedAt>=0&&typeof session.expiresAt==='number'&&Number.isFinite(session.expiresAt)&&session.expiresAt>=0&&Math.max(session.authorizedAt,session.expiresAt)<=evidence.now-86400000;
 const known=['pending','active','waiting','revoked','released'].includes(session?.state||'');
 const historical=old&&known&&Number.isFinite(evidence.now)&&evidence.campaignExists===false&&evidence.scopeOwned===false&&evidence.sourceFresh===true&&evidence.stationPresent===false&&evidence.nativeGrantPresent===false;
 return {classification:historical?'historical-unowned':'current-or-unverified',cleanupPending};
}
