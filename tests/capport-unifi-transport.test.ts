import {afterEach,describe,it,expect,vi} from 'vitest';
import {createServer,type Server} from 'node:http';
import {UnifiClient} from '@/lib/unifi';
let server:Server|undefined;
afterEach(async()=>{vi.unstubAllGlobals();UnifiClient.clearSessionCache();if(server){server.closeAllConnections();await new Promise<void>(resolve=>server!.close(()=>resolve()));server=undefined;}});
describe('CAPPORT request-wide UniFi cancellation',()=>{
 it('stops a pending HTTP body and closes its connection when the shared deadline aborts',async()=>{
  const controller=new AbortController();let received!:()=>void;const started=new Promise<void>(resolve=>received=resolve);let responseClosed!:()=>void;const closed=new Promise<void>(resolve=>responseClosed=resolve);
  server=createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.write('{"data":');res.on('close',responseClosed);received();});
  await new Promise<void>(resolve=>server!.listen(0,'127.0.0.1',resolve));const address=server.address() as {port:number};
  const client=new UnifiClient({controllerUrl:`http://127.0.0.1:${address.port}`,site:'default',requestSignal:controller.signal});
  const result=client.siteRequest('stat/sta');const assertion=expect(result).rejects.toThrow();await started;controller.abort(Error('capport deadline'));await assertion;await closed;
 });
 it('never starts a device request after its request-wide budget is exhausted',async()=>{
  const controller=new AbortController();controller.abort(Error('capport deadline'));const fetch=vi.fn().mockResolvedValue(new Response('{"data":[]}'));vi.stubGlobal('fetch',fetch);
  const client=new UnifiClient({controllerUrl:'https://controller.test',site:'default',requestSignal:controller.signal});
  await expect(client.siteRequest('stat/sta')).rejects.toThrow('capport deadline');expect(fetch).not.toHaveBeenCalled();
 });
 it('stops the login fallback loop immediately after cancellation',async()=>{
  const controller=new AbortController();const fetch=vi.fn().mockImplementation(async()=>{controller.abort(Error('capport deadline'));throw Error('connection failed');});vi.stubGlobal('fetch',fetch);
  const client=new UnifiClient({controllerUrl:'https://controller.test',username:'u',password:'p',requestSignal:controller.signal});
  await expect(client.login()).rejects.toThrow('capport deadline');expect(fetch).toHaveBeenCalledTimes(1);
 });
 it('does not relogin or retry a 401 after the overall deadline',async()=>{
  const controller=new AbortController();const fetch=vi.fn().mockImplementation(async()=>{controller.abort(Error('capport deadline'));return new Response('{"meta":{"rc":"error","msg":"api.err.LoginRequired"}}',{status:401});});vi.stubGlobal('fetch',fetch);
  const client=new UnifiClient({controllerUrl:'https://controller.test',username:'u',password:'p',requestSignal:controller.signal});
  await expect(client.siteRequest('stat/sta')).rejects.toThrow('capport deadline');expect(fetch).toHaveBeenCalledTimes(1);
 });
});
