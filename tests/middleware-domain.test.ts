import {afterEach,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
import {proxy as middleware,config} from '@/proxy';
afterEach(()=>vi.unstubAllEnvs());
it('keeps a double-slash path on the trusted domain instead of allowing a protocol-relative redirect',()=>{
 const r=middleware(new NextRequest('https://solutionai.com.vn//attacker.test/path'));
 expect(r.headers.get('location')).toBe('https://wifi.nxbctqg.net//attacker.test/path');
});
it('redirects legacy admin and portal bookmarks to the primary HTTPS origin preserving path and query',()=>{
 for(const path of ['/admin/unifi/ssids?siteId=default','/portal?ssid=MARKETING&id=a%3Ab']){
  const r=middleware(new NextRequest('https://solutionai.com.vn'+path));
  expect(r.status).toBe(308);expect(r.headers.get('location')).toBe('https://wifi.nxbctqg.net'+path);
 }
 expect(config.matcher).toContain('/:path*');
});
it('recognizes the legacy forwarded host through a reverse proxy before API rewriting',()=>{
 vi.stubEnv('APP_SERVER_MODE','frontend');vi.stubEnv('BACKEND_URL','http://127.0.0.1:3001');
 const r=middleware(new NextRequest('http://localhost:3000/api/unifi/ssids?siteId=default',{headers:{'x-forwarded-host':'solutionai.com.vn','host':'localhost:3000'}}));
 expect(r.status).toBe(308);expect(r.headers.get('location')).toBe('https://wifi.nxbctqg.net/api/unifi/ssids?siteId=default');
});
it('keeps the primary hostname and localhost API routing without accepting suffix lookalikes',()=>{
 vi.stubEnv('APP_SERVER_MODE','frontend');vi.stubEnv('BACKEND_URL','http://127.0.0.1:3001');
 for(const host of ['wifi.nxbctqg.net','localhost:3000','solutionai.com.vn.attacker.test']){
  const r=middleware(new NextRequest(`http://${host}/api/auth/me`));
  expect(r.headers.get('location')).toBeNull();expect(r.headers.get('x-middleware-rewrite')).toBe('http://127.0.0.1:3001/api/auth/me');
 }
});
it('never lets a shared cache keep the legacy-domain redirect chosen from X-Forwarded-Host',()=>{
 const r=middleware(new NextRequest('https://wifi.nxbctqg.net/_next/static/app.js',{headers:{'x-forwarded-host':'solutionai.com.vn','host':'wifi.nxbctqg.net'}}));
 expect(r.status).toBe(308);
 expect(r.headers.get('cache-control')).toBe('no-store');
 expect(r.headers.get('vary')).toContain('X-Forwarded-Host');
});
