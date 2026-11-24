import {EventEmitter} from 'node:events';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const {Client}=require('ssh2') as {Client:{prototype:any}};
const m=vi.hoisted(()=>({find:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{systemSetting:{findUnique:m.find}}}));
import {readManagedApRoamingStations,readManagedApSnapshot} from '@/lib/network/ap-ssh';
import {resetSharedCaches} from '@/lib/network/shared-cache-registry';
const input={connectionId:'conn',site:'s1',apMac:'22:33:44:55:66:77',host:'192.168.0.80',username:'admin',password:'secret',controllerVaps:[{id:'3',wlanconf_id:'w1',bssid:'22:33:44:55:66:79',essid:'Open',is_guest:true}]};
let snapshot:any,status:string,proof:string,commands:string[],forwarding:string;
beforeEach(()=>{m.find.mockResolvedValue({value:{sha256:'a'.repeat(64)}});commands=[];forwarding='Name: guest_authorized_mac\nType: hash:mac\nMembers:\n';snapshot={mac:input.apMac,vap_table:[{id:'3',name:'rai1',bssid:'22:33:44:55:66:79',essid:'Open',up:true,state:'RUN',sta_table:[{mac:'aa:bb:cc:dd:ee:ff',authorized:true,ip:'192.168.2.51'}]}]};status='state=ENABLED\nbss[0]=rai1\nbssid[0]=22:33:44:55:66:79\nssid[0]=Open\n';proof='aa:bb:cc:dd:ee:ff\nflags=[AUTH][ASSOC][AUTHORIZED]\n';vi.spyOn(Client.prototype,'connect').mockImplementation(function(this:any,options:any){queueMicrotask(()=>{if(options.hostVerifier('a'.repeat(64)))this.emit('ready');else this.emit('error',Error('key'))});return this;});vi.spyOn(Client.prototype,'end').mockImplementation(function(this:any){return this});vi.spyOn(Client.prototype,'exec').mockImplementation(function(this:any,command:any,callback:any){commands.push(command);const ch:any=new EventEmitter();ch.stderr=new EventEmitter();ch.end=()=>queueMicrotask(()=>{ch.emit('data',Buffer.from(command==='mca-dump'?JSON.stringify(snapshot):command==='ipset list guest_authorized_mac'?forwarding:command.endsWith(' status')?status:proof));ch.emit('close',0)});callback(undefined,ch);return this});});
afterEach(()=>vi.restoreAllMocks());
it('discovers an associated guest independently of Controller and reports missing forwarding',async()=>{expect(await readManagedApRoamingStations(input)).toEqual([expect.objectContaining({mac:'aa:bb:cc:dd:ee:ff',ap_mac:input.apMac,wlanconf_id:'w1',essid:'Open',is_wired:false,authorized:false,apControlVerified:true})]);expect(commands.some(c=>/deauth|restore|authorize/.test(c)&&c!=='ipset list guest_authorized_mac')).toBe(false)});
it('only confirms forwarding when both native station and MAC set agree',async()=>{forwarding+='aa:bb:cc:dd:ee:ff\n';expect((await readManagedApRoamingStations(input))[0].authorized).toBe(true);snapshot.vap_table[0].sta_table[0].authorized=false;resetSharedCaches();/* a later observation, past the 1s shared mca-dump window */expect((await readManagedApRoamingStations(input))[0].authorized).toBe(false)});
it.each(['FAIL\n','aa:bb:cc:dd:ee:ff\nflags=[AUTH]\n','aa:bb:cc:dd:ee:00\nflags=[ASSOC]\n'])('ignores stale or mismatched control-socket evidence',async value=>{proof=value;expect(await readManagedApRoamingStations(input)).toEqual([])});
it('refuses missing pin and never boots trust from an observation',async()=>{m.find.mockResolvedValue(null);await expect(readManagedApRoamingStations(input)).rejects.toThrow('existing SSH host identity');expect(commands).toEqual([])});
it.each(['bssid','ssid','state'])('rejects a mismatched %s control socket',async kind=>{status=kind==='bssid'?status.replace('66:79','66:80'):kind==='ssid'?status.replace('Open','Other'):status.replace('ENABLED','DISABLED');expect(await readManagedApRoamingStations(input)).toEqual([])});
it('never probes an injected interface or foreign WLAN',async()=>{snapshot.vap_table[0].name='rai1;reboot';expect(await readManagedApRoamingStations(input)).toEqual([]);snapshot.vap_table[0].name='rai1';input.controllerVaps[0].is_guest=false;expect(await readManagedApRoamingStations(input)).toEqual([]);input.controllerVaps[0].is_guest=true;expect(commands).not.toContain(expect.stringContaining('reboot'))});
it('closes a stalled observer SSH session at its total deadline',async()=>{
 vi.useFakeTimers();const destroy=vi.spyOn(Client.prototype,'destroy').mockImplementation(function(this:any){return this});
 vi.mocked(Client.prototype.exec).mockImplementation(function(this:any,_command:any,callback:any){const ch:any=new EventEmitter();ch.stderr=new EventEmitter();ch.end=()=>{};callback(undefined,ch);return this});
 let failure:string|undefined;const pending=readManagedApRoamingStations({...input,deadlineMs:1000} as any).catch(e=>{failure=e.message});
 try{await vi.advanceTimersByTimeAsync(1001);expect(failure).toBe('AP observation deadline exceeded');expect(destroy).toHaveBeenCalled();}
 finally{await vi.advanceTimersByTimeAsync(6000);await pending;vi.useRealTimers();}
});

it('checks the requested portal MAC on hostapd and removes a stale mca row',async()=>{
 proof='FAIL\n';const result:any=await readManagedApSnapshot({...input,stationMac:'aa:bb:cc:dd:ee:ff'});
 expect(result.vap_table[0].sta_table).toEqual([]);
 expect(commands).toContain('/usr/sbin/hostapd_cli -i rai1 sta aa:bb:cc:dd:ee:ff');
});
it('attests only the requested portal MAC even when many stations precede it',async()=>{
 snapshot.vap_table[0].sta_table.unshift(...Array.from({length:20},(_,i)=>({mac:`aa:bb:cc:dd:aa:${String(i).padStart(2,'0')}`})));
 const result:any=await readManagedApSnapshot({...input,stationMac:'aa:bb:cc:dd:ee:ff'});
 expect(result.vap_table[0].sta_table).toEqual([expect.objectContaining({mac:'aa:bb:cc:dd:ee:ff'})]);
 expect(commands.filter(c=>c.includes(' sta '))).toHaveLength(1);
});

it('collects all managed guest AP hints even beyond the bounded control-socket audit queue',async()=>{
 snapshot.vap_table[0].sta_table=Array.from({length:20},(_,i)=>({mac:`02:11:22:33:44:${i.toString(16).padStart(2,'0')}`,uptime:i,authorized:true,ip:'192.168.3.92'}));
 const collect=vi.fn();await readManagedApRoamingStations({...input,collectAssociationHints:collect});
 expect(collect).toHaveBeenCalledOnce();const hints=collect.mock.calls[0][0];expect(hints).toHaveLength(20);
 expect(hints[19]).toMatchObject({mac:'02:11:22:33:44:13',apMac:input.apMac,wlanId:'w1',ssid:'Open'});expect(hints[19].authorized).toBeUndefined();expect(hints[19].ip).toBeUndefined();
});

it('fits fresh portal evidence inside one independent-command round trip after AP identity',async()=>{
 vi.useFakeTimers();
 vi.mocked(Client.prototype.exec).mockImplementation(function(this:any,command:any,callback:any){
  commands.push(command);const ch:any=new EventEmitter();ch.stderr=new EventEmitter();
  ch.end=()=>setTimeout(()=>{ch.emit('data',Buffer.from(command==='mca-dump'?JSON.stringify(snapshot):command==='ipset list guest_authorized_mac'?forwarding:command.endsWith(' status')?status:proof));ch.emit('close',0);},100);
  callback(undefined,ch);return this;
 });
 let complete=false;const task=readManagedApSnapshot({...input,stationMac:'aa:bb:cc:dd:ee:ff',requirePinned:true,deadlineMs:1000}).then(r=>{complete=true;return r;});
 try{await vi.advanceTimersByTimeAsync(220);expect(complete).toBe(true);expect((await task as any).vap_table[0].sta_table).toHaveLength(1);}
 finally{await vi.advanceTimersByTimeAsync(1000);await task;vi.useRealTimers();}
});
it.each(['bssid','ssid','state'])('targeted portal evidence refuses mismatched %s even when forwarding permits the MAC',async kind=>{
 forwarding+='aa:bb:cc:dd:ee:ff\n';status=kind==='bssid'?status.replace('66:79','66:80'):kind==='ssid'?status.replace('Open','Other'):status.replace('ENABLED','DISABLED');
 await expect(readManagedApSnapshot({...input,stationMac:'aa:bb:cc:dd:ee:ff',requirePinned:true})).rejects.toThrow('control socket');
});
it('targeted portal evidence refuses an unreadable forwarding set despite valid station proof',async()=>{
 forwarding='FAIL\n';await expect(readManagedApSnapshot({...input,stationMac:'aa:bb:cc:dd:ee:ff',requirePinned:true})).rejects.toThrow('enforcement evidence');
});
it('exposes traffic only from fresh authenticated hostapd proof, never mca counters',async()=>{
 snapshot.vap_table[0].sta_table[0].apRxBytes=999999;
 snapshot.vap_table[0].sta_table[0].apTrafficObservedAt=1;
 proof+='rx_bytes=1234\n';
 const observed=(await readManagedApRoamingStations(input))[0];expect(observed.apRxBytes).toBe(1234);expect(observed.apTrafficObservedAt).toBeGreaterThan(1);
 const portal:any=await readManagedApSnapshot({...input,stationMac:'aa:bb:cc:dd:ee:ff'});expect(portal.vap_table[0].sta_table[0].apRxBytes).toBe(1234);
 proof=proof.replace('rx_bytes=1234\n','');const missing:any=await readManagedApSnapshot({...input,stationMac:'aa:bb:cc:dd:ee:ff'});expect(missing.vap_table[0].sta_table[0].apRxBytes).toBeUndefined();
});
it('does not label cached mca traffic fields as fresh when no hostapd target was requested',async()=>{
 Object.assign(snapshot.vap_table[0].sta_table[0],{apRxBytes:100,apTrafficObservedAt:Date.now()});const result:any=await readManagedApSnapshot(input);
 expect(result.vap_table[0].sta_table[0].apRxBytes).toBeUndefined();
});
