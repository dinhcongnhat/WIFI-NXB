import {it,expect} from 'vitest';
import {classifyObsoleteSession} from '@/lib/network/campaign-session-classification';
const now=Date.parse('2026-11-09T12:00:00Z');
const session={authorizedAt:now-3*86400000,expiresAt:now-2*86400000,state:'waiting',cachePending:['ap1']};
const evidence={now,campaignExists:false,scopeOwned:false,sourceFresh:true,stationPresent:false,nativeGrantPresent:false};
it('classifies old unowned work separately while retaining cache cleanup responsibility',()=>{
 expect(classifyObsoleteSession(session,evidence)).toEqual({classification:'historical-unowned',cleanupPending:true});
});
it('keeps unknown, live, recent or currently owned records actionable',()=>{
 for(const patch of [{sourceFresh:false},{stationPresent:true},{nativeGrantPresent:true},{campaignExists:true},{scopeOwned:true}])expect(classifyObsoleteSession(session,{...evidence,...patch}).classification).toBe('current-or-unverified');
 expect(classifyObsoleteSession({...session,expiresAt:now-1000},evidence).classification).toBe('current-or-unverified');
 expect(classifyObsoleteSession({...session,state:'unrecognized'},evidence).classification).toBe('current-or-unverified');
 expect(classifyObsoleteSession(null,evidence).classification).toBe('current-or-unverified');
});

it('requires explicit negative evidence rather than treating omitted observations as absent',()=>{
 const partial={...evidence} as any;delete partial.stationPresent;
 expect(classifyObsoleteSession(session,partial).classification).toBe('current-or-unverified');
});
