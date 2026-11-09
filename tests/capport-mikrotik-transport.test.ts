import {afterEach,describe,it,expect,vi} from 'vitest';
import {createServer,type Server} from 'node:http';
import {MikrotikClient} from '@/lib/mikrotik';
let server:Server|undefined;
afterEach(async()=>{vi.restoreAllMocks();if(server){server.closeAllConnections();await new Promise<void>(resolve=>server!.close(()=>resolve()));server=undefined;}});
async function listen(){await new Promise<void>(resolve=>server!.listen(0,'127.0.0.1',resolve));return `http://127.0.0.1:${(server!.address() as {port:number}).port}`;}
describe('CAPPORT MikroTik body timeout',()=>{
 it('keeps the configured timeout active after headers and closes a stalled body socket',async()=>{
  let started=false,closed=false;
  server=createServer((_req,res)=>{started=true;res.writeHead(200,{'Content-Type':'application/json'});res.write('[');res.on('close',()=>{closed=true;});});
  const host=await listen(),client=new MikrotikClient({host,username:'reader',password:'test',timeoutMs:1000,allowInsecure:false});
  const pending=client.rawGet('/ip/dhcp-server/lease');
  await expect(pending).rejects.toThrow();expect(started).toBe(true);await expect.poll(()=>closed).toBe(true);
 },10000);
 it('reads a complete REST response normally and clears the timeout after the body settles',async()=>{
  const timer=vi.spyOn(globalThis,'setTimeout'),clear=vi.spyOn(globalThis,'clearTimeout');
  server=createServer((req,res)=>{expect(req.url).toBe('/rest/ip/dhcp-server/lease');res.writeHead(200,{'Content-Type':'application/json'});res.end('[{"status":"bound","active-address":"192.168.2.100"}]');});
  const host=await listen(),client=new MikrotikClient({host,username:'reader',password:'test',timeoutMs:5000,allowInsecure:false});
  await expect(client.rawGet('/ip/dhcp-server/lease')).resolves.toEqual([{status:'bound','active-address':'192.168.2.100'}]);
  const index=timer.mock.calls.findIndex(([,delay])=>delay===5000);expect(index).toBeGreaterThanOrEqual(0);expect(clear).toHaveBeenCalledWith(timer.mock.results[index].value);
 });
});
