import {afterAll,beforeAll,describe,expect,it} from 'vitest';
import {createServer,type Server} from 'node:https';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {deviceFetch} from '@/lib/network/transport';
let server:Server,folder:string,url:string;
beforeAll(async()=>{
 folder=mkdtempSync(join(tmpdir(),'wifi-device-tls-'));
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(folder,'key.pem'),'-out',join(folder,'cert.pem'),'-subj','/CN=localhost','-days','1'],{stdio:'ignore'});
 server=createServer({key:readFileSync(join(folder,'key.pem')),cert:readFileSync(join(folder,'cert.pem'))},(_req,res)=>{res.writeHead(200,{'content-type':'application/json'});res.end('{"connected":true}');});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));url=`https://127.0.0.1:${(server.address() as {port:number}).port}`;
});
afterAll(async()=>{await new Promise<void>(resolve=>server.close(()=>resolve()));rmSync(folder,{recursive:true,force:true});});
describe('per-connection device TLS policy',()=>{
 it('validates certificates even if a legacy deployment globally disabled verification',async()=>{
  const previous=process.env.NODE_TLS_REJECT_UNAUTHORIZED;process.env.NODE_TLS_REJECT_UNAUTHORIZED='0';
  try{await expect(deviceFetch(url,{},false)).rejects.toThrow();const response=await deviceFetch(url,{},true);expect(await response.json()).toEqual({connected:true});expect(process.env.NODE_TLS_REJECT_UNAUTHORIZED).toBe('0');}
  finally{if(previous===undefined)delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;else process.env.NODE_TLS_REJECT_UNAUTHORIZED=previous;}
 });
});
describe('fetch path limits (audit F-4ff8bd8ed2)',()=>{
 it('rejects redirects, oversized bodies and non-HTTP schemes on the plain fetch path',async()=>{
  const {createServer:createHttp}=await import('node:http');
  const plain=createHttp((req,res)=>{if(req.url==='/redirect'){res.writeHead(302,{location:'http://169.254.169.254/'});res.end();return;}if(req.url==='/big'){res.writeHead(200);const chunk=Buffer.alloc(1024*1024);let n=0;const pump=()=>{while(n<21){n++;if(!res.write(chunk))return res.once('drain',pump);}res.end();};pump();return;}res.end('ok');});
  await new Promise<void>(resolve=>plain.listen(0,'127.0.0.1',resolve));const base=`HTTP://127.0.0.1:${(plain.address() as {port:number}).port}`;
  try{
   await expect(deviceFetch(`${base}/redirect`)).rejects.toThrow(/redirect/i);
   await expect(deviceFetch(`${base}/big`)).rejects.toThrow(/size limit/);
   expect(await (await deviceFetch(`${base}/ok`)).text()).toBe('ok');
   await expect(deviceFetch('file:///etc/passwd')).rejects.toThrow(/scheme/);
  }finally{plain.closeAllConnections();await new Promise<void>(resolve=>plain.close(()=>resolve()));}
 });
});
