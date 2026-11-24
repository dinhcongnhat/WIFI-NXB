import {EventEmitter} from 'node:events';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const {Client}=require('ssh2') as {Client:{prototype:any}};
const m=vi.hoisted(()=>({find:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{systemSetting:{findUnique:m.find}}}));
import {requestApBssTransition} from '@/lib/network/ap-ssh';
const input={connectionId:'conn',site:'default',apMac:'a4:f8:ff:32:b4:b7',host:'192.168.0.28',username:'u',password:'p',vapName:'rai1',mac:'AA:BB:CC:00:00:01',target:{bssid:'A6:F8:FF:12:C5:5A',channel:36}};
let commands:string[],reply:string;
beforeEach(()=>{commands=[];reply='OK\n';m.find.mockResolvedValue({value:{sha256:'a'.repeat(64)}});
 vi.spyOn(Client.prototype,'connect').mockImplementation(function(this:any,o:any){queueMicrotask(()=>{if(o.hostVerifier('a'.repeat(64)))this.emit('ready');else this.emit('error',Error('key'));});return this;});
 vi.spyOn(Client.prototype,'end').mockImplementation(function(this:any){return this;});
 vi.spyOn(Client.prototype,'exec').mockImplementation(function(this:any,command:any,cb:any){commands.push(command);const ch:any=new EventEmitter();ch.stderr=new EventEmitter();ch.end=()=>queueMicrotask(()=>{ch.emit('data',Buffer.from(command==='mca-cli-op info'?'MAC Address: a4:f8:ff:32:b4:b7\n':reply));ch.emit('close',0);});cb(undefined,ch);return this;});
});
afterEach(()=>vi.restoreAllMocks());
it('sends a suggestion-only 802.11v request on the pinned AP for the exact room VAP',async()=>{
 expect(await requestApBssTransition(input)).toBe(true);
 expect(commands).toEqual(['mca-cli-op info','/usr/sbin/hostapd_cli -i rai1 bss_tm_req aa:bb:cc:00:00:01 pref=1 abridged=1 valid_int=200 neighbor=a6:f8:ff:12:c5:5a,0x00000000,115,36,9']);
 expect(commands[1]).not.toContain('disassoc');
 reply='FAIL\n';expect(await requestApBssTransition(input)).toBe(false);
});
it('rejects injected interfaces, bad target BSSIDs and non-5 GHz channels before connecting',async()=>{
 for(const bad of [{vapName:'rai1;reboot'},{target:{bssid:'x',channel:36}},{target:{bssid:'a6:f8:ff:12:c5:5a',channel:6}}])
  await expect(requestApBssTransition({...input,...bad} as any)).rejects.toThrow('Invalid BSS transition request');
 expect(commands).toEqual([]);
});
it('refuses an AP without a pinned SSH host identity',async()=>{
 m.find.mockResolvedValue(null);
 await expect(requestApBssTransition(input)).rejects.toThrow('existing SSH host identity');expect(commands).toEqual([]);
});
