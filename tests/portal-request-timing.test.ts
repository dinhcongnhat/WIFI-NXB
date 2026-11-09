import {it,expect,vi} from 'vitest';
import {createPortalRequestTiming} from '../src/lib/portal-request-timing';
it('records bounded phase durations once, including failed operations, with a generated request ID and no payload',async()=>{
 let now=10;const write=vi.fn();const timing=createPortalRequestTiming('connect',()=>now,write);
 expect(await timing.measure('source',async()=>{now=25;return 'value';})).toBe('value');
 await expect(timing.measure('authorization',async()=>{now=75;throw Error('secret query');})).rejects.toThrow('secret query');
 timing.finish();timing.finish();expect(write).toHaveBeenCalledTimes(1);
 expect(write.mock.calls[0]).toEqual(['[portal-timing]',{route:'connect',requestId:expect.stringMatching(/^[a-f0-9-]{36}$/),durationMs:65,sourceMs:15,authorizationMs:50}]);
});
