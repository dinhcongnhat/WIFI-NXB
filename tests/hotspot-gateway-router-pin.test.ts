import {afterEach,describe,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({created:[] as Record<string,unknown>[],rows:[] as Record<string,unknown>[]}));
vi.mock('@/lib/prisma',()=>({prisma:{networkConnection:{findMany:vi.fn(async({where}:any)=>m.rows.filter(r=>r.provider===where.provider&&(where.isDefault===undefined||r.isDefault===where.isDefault)))}}}));
vi.mock('@/lib/network/secrets',()=>({decryptCredentials:()=>({password:'x'})}));
vi.mock('@/lib/mikrotik',()=>({MikrotikClient:class{constructor(c:Record<string,unknown>){m.created.push(c);} async rawRequest(){return [];}}}));
import {hotspotRouter} from '@/lib/network/hotspot-gateway';

const row=(name:string,baseUrl:string,isDefault:boolean)=>({name,baseUrl,isDefault,provider:'MIKROTIK',username:'admin',encryptedCredentials:'',config:{}});
afterEach(()=>{vi.unstubAllEnvs();m.created.length=0;});

describe('hotspot gateway router selection',()=>{
 it('uses the pinned router even when the "default" MikroTik connection was switched to a switch (24/11 incident)',async()=>{
  m.rows=[row('MikroTik - SWITCH T2','http://192.168.0.5',true),row('MikroTik - ROUTER 1','http://192.168.0.2',false)];
  vi.stubEnv('HOTSPOT_GATEWAY_ROUTER','http://192.168.0.2/');
  await hotspotRouter();
  expect(m.created.at(-1)).toMatchObject({host:'http://192.168.0.2'});
 });
 it('falls back to the default connection only when nothing is pinned',async()=>{
  m.rows=[row('MikroTik - ROUTER 1','http://192.168.0.2',true)];
  vi.stubEnv('HOTSPOT_GATEWAY_ROUTER','');
  await hotspotRouter();
  expect(m.created.at(-1)).toMatchObject({host:'http://192.168.0.2'});
 });
 it('refuses to guess when the pinned router is not configured',async()=>{
  m.rows=[row('MikroTik - SWITCH T2','http://192.168.0.5',true)];
  vi.stubEnv('HOTSPOT_GATEWAY_ROUTER','http://192.168.0.2');
  await expect(hotspotRouter()).rejects.toMatchObject({status:503});
 });
});
