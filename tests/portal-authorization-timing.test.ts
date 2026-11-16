import {expect,it,vi} from 'vitest';
import {measurePortalAuthorization,withPortalAuthorizationTiming} from '@/lib/network/portal-authorization-timing';
it('keeps concurrent authorization stage timings separate and logs failures without credentials',async()=>{
 const log=vi.spyOn(console,'info').mockImplementation(()=>{});
 try{
  const result=await Promise.allSettled([
   withPortalAuthorizationTiming(()=>measurePortalAuthorization('apSnapshot1',async()=>{await Promise.resolve();return 'ok';})),
   withPortalAuthorizationTiming(()=>measurePortalAuthorization('grant',async()=>{throw Error('secret-token');})),
  ]);
  expect(result[0]).toEqual({status:'fulfilled',value:'ok'});expect(result[1].status).toBe('rejected');
  const rows=log.mock.calls.filter(row=>row[0]==='[portal-timing]').map(row=>row[1]);
  expect(rows).toHaveLength(2);expect(rows.find(row=>'apSnapshot1Ms'in row)).not.toHaveProperty('grantMs');expect(rows.find(row=>'grantMs'in row)).not.toHaveProperty('apSnapshot1Ms');
  expect(JSON.stringify(rows)).not.toContain('secret-token');
 }finally{log.mockRestore();}
});
