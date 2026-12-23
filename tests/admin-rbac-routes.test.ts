import {describe,expect,it} from 'vitest';
import {readdirSync,readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {apiFeatureRule} from '@/lib/permissions';

/** Every API route must be public on purpose, Superadmin-only on purpose, or owned by a feature checkbox. */
const PUBLIC=new Set(['/api/auth/login','/api/auth/logout','/api/auth/refresh','/api/captive','/api/connect','/api/connect/status','/api/portal','/api/login','/api/attendance/portal/submit','/api/attendance/portal/skip','/api/video-start','/api/video-complete','/api/media/x','/api/monitor/health']);
const SUPERADMIN_ONLY=new Set(['/api/admin/accounts','/api/admin/accounts/x','/api/admin/accounts/x/unlock','/api/admin/audit','/api/settings','/api/settings/test-mikrotik','/api/settings/test-unifi','/api/network/connections/x','/api/network/connections/x/test','/api/users']);
function routes(dir:string,prefix='/api'):{path:string;source:string}[]{
 return readdirSync(dir).flatMap(name=>{
  const full=join(dir,name);
  if(statSync(full).isDirectory())return routes(full,`${prefix}/${/^\[.*\]$/.test(name)?'x':name}`);
  return name==='route.ts'?[{path:prefix,source:readFileSync(full,'utf8')}]:[];
 });
}
describe('API route permission coverage',()=>{
 const all=routes(join(process.cwd(),'src/app/api'));
 it('classifies every route',()=>{
  const unclassified=all.filter(r=>!PUBLIC.has(r.path)&&!SUPERADMIN_ONLY.has(r.path)&&!apiFeatureRule(r.path)).map(r=>r.path);
  expect(unclassified).toEqual([]);
 });
 it('keeps Superadmin-only routes on the admin level',()=>{
  for(const route of all.filter(r=>SUPERADMIN_ONLY.has(r.path)))expect(route.source,route.path).not.toMatch(/withPermission\(\s*['"](read|operate)['"]/);
 });
 it('rate-limits every public portal write and read',()=>{
  for(const route of all.filter(r=>PUBLIC.has(r.path)&&!['/api/auth/login','/api/auth/logout','/api/media/x','/api/monitor/health'].includes(r.path)))expect(route.source,route.path).toContain('withSourceRateLimit');
 });
});
