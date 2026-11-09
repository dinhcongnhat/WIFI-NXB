import {EventEmitter} from 'node:events';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const {Client}=require('ssh2') as {Client:{prototype:any}};
const m=vi.hoisted(()=>({find:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{systemSetting:{findUnique:m.find}}}));
import {disconnectApGuest} from '@/lib/network/ap-ssh';
const input={connectionId:'conn',site:'s1',apMac:'22:33:44:55:66:77',host:'192.168.0.80',username:'admin',password:'secret',mac:'aa:bb:cc:dd:ee:ff',wlanId:'w1',ssid:'Open',controllerVaps:[{id:'3',wlanconf_id:'w1',bssid:'22:33:44:55:66:79',essid:'Open',is_guest:true}]};
let snapshot:any,status:string,reply:string,commands:string[],forwarding:string;
beforeEach(()=>{
 m.find.mockResolvedValue({value:{sha256:'a'.repeat(64)}});commands=[];reply='OK\n';forwarding='Name: guest_authorized_mac\nType: hash:mac\nMembers:\n';
 snapshot={mac:input.apMac,vap_table:[{id:'3',name:'rai1',bssid:'22:33:44:55:66:79',essid:'Open',up:true,state:'RUN',sta_table:[{mac:input.mac,authorized:false}]}]};
 status='state=ENABLED\nbss[0]=rai1\nbssid[0]=22:33:44:55:66:79\nssid[0]=Open\n';
 vi.spyOn(Client.prototype,'connect').mockImplementation(function(this:any,options:any){queueMicrotask(()=>{if(options.hostVerifier('a'.repeat(64)))this.emit('ready');else this.emit('error',Error('host key'));});return this;});
 vi.spyOn(Client.prototype,'end').mockImplementation(function(this:any){return this;});
 vi.spyOn(Client.prototype,'exec').mockImplementation(function(this:any,command:any,callback:any){
  commands.push(command);const channel:any=new EventEmitter();channel.stderr=new EventEmitter();channel.end=()=>queueMicrotask(()=>{channel.emit('data',Buffer.from(command==='mca-dump'?JSON.stringify(snapshot):command==='ipset list guest_authorized_mac'?forwarding:command.endsWith(' status')?status:reply));channel.emit('close',0);});callback(undefined,channel);return this;
 });
});
afterEach(()=>vi.restoreAllMocks());
it('disconnects only the verified guest MAC on its exact live hostapd interface',async()=>{
 const lease=vi.fn().mockResolvedValue(undefined);expect(await disconnectApGuest({...input,assertLease:lease})).toBe('disconnected');
 expect(commands).toEqual(['mca-dump','ipset list guest_authorized_mac','/usr/sbin/hostapd_cli -i rai1 status','/usr/sbin/hostapd_cli -i rai1 deauthenticate aa:bb:cc:dd:ee:ff']);expect(lease).toHaveBeenCalledTimes(1);
});
it('does not disconnect absent or moved stations',async()=>{
 snapshot.vap_table[0].sta_table=[];expect(await disconnectApGuest(input)).toBe('offline');expect(commands).toEqual(['mca-dump']);
 snapshot.vap_table[0].sta_table=[{mac:input.mac,authorized:false}];snapshot.vap_table[0].essid='Other';expect(await disconnectApGuest(input)).toBe('skipped');expect(commands.filter(c=>c.includes('deauthenticate'))).toEqual([]);
});
it.each(['authorized','duplicate','interface','identity'])('rejects unsafe %s evidence before mutation',async(kind)=>{
 if(kind==='authorized'){snapshot.vap_table[0].sta_table[0].authorized=true;forwarding+=input.mac+'\n';}
 if(kind==='duplicate')snapshot.vap_table.push({...snapshot.vap_table[0]});
 if(kind==='interface')snapshot.vap_table[0].name='rai1;reboot';
 if(kind==='identity')snapshot.mac='22:33:44:55:66:88';
 await expect(disconnectApGuest(input)).rejects.toThrow();expect(commands.filter(c=>c.includes('deauthenticate'))).toEqual([]);
});
it.each(['bssid','ssid','state','interface'])('rejects a hostapd socket with mismatched %s',async(kind)=>{
 if(kind==='bssid')status=status.replace('66:79','66:80');
 if(kind==='ssid')status=status.replace('Open','Other');
 if(kind==='state')status=status.replace('ENABLED','DISABLED');
 if(kind==='interface')status=status.replace('bss[0]=rai1','bss[0]=rai2');
 await expect(disconnectApGuest(input)).rejects.toThrow();expect(commands.filter(c=>c.includes('deauthenticate'))).toEqual([]);
});
it('honors the current lease immediately before the native command',async()=>{
 await expect(disconnectApGuest({...input,assertLease:async()=>{throw Error('lease lost')}})).rejects.toThrow('lease lost');expect(commands.filter(c=>c.includes('deauthenticate'))).toEqual([]);
});
it('requires a native OK and rejects injected MACs before SSH',async()=>{
 reply='FAIL\n';await expect(disconnectApGuest(input)).rejects.toThrow();commands=[];
 await expect(disconnectApGuest({...input,mac:'aa;reboot'})).rejects.toThrow();expect(commands).toEqual([]);
});
it('refuses native deauthentication without a concrete BSSID even on a legacy global WLAN id',async()=>{
 snapshot.vap_table[0].id='w1';delete snapshot.vap_table[0].bssid;
 const legacy={...input,controllerVaps:[{id:'w1',essid:'Open',is_guest:true}]};
 status=status.replace('bssid[0]=22:33:44:55:66:79\n','');
 await expect(disconnectApGuest(legacy)).rejects.toThrow();expect(commands.filter(c=>c.includes('deauthenticate'))).toEqual([]);
});

it('deauthenticates a revoked MAC when station authorization is stale but actual forwarding is denied',async()=>{
 snapshot.vap_table[0].sta_table[0].authorized=true;
 expect(await disconnectApGuest(input)).toBe('disconnected');
 expect(commands).toContain('ipset list guest_authorized_mac');
});
it('never deauthenticates a MAC still in the forwarding set even if its station flag says false',async()=>{
 forwarding+=input.mac+'\n';
 await expect(disconnectApGuest(input)).rejects.toThrow();
 expect(commands.filter(c=>c.includes('deauthenticate'))).toEqual([]);
});
