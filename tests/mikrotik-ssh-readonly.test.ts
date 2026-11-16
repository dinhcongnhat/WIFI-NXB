import {EventEmitter} from 'node:events';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({find:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{systemSetting:{findUnique:m.find}}}));
import {readPinnedMikrotikSnapshot} from '@/lib/network/mikrotik-ssh-readonly';
const {Client}=require('ssh2') as {Client:{prototype:any}};
const connection:any={id:'switch',provider:'MIKROTIK',baseUrl:'https://192.168.0.5',username:'ops',credentials:{password:'test'},config:{}};
let commands:string[],interfaces:any[],fingerprint:string,resource:unknown;
beforeEach(()=>{
 commands=[];resource=[{'mac-address':'aa:bb:cc:dd:ee:ff','on-interface':'ether1',dynamic:true}];fingerprint='a'.repeat(64);interfaces=[{name:'bridge','mac-address':'22:33:44:55:66:77'}];m.find.mockResolvedValue({value:{sha256:fingerprint,mac:interfaces[0]['mac-address']}});
 vi.spyOn(Client.prototype,'connect').mockImplementation(function(this:any,options:any){queueMicrotask(()=>options.hostVerifier(fingerprint)?this.emit('ready'):this.emit('error',Error('pin')));return this;});
 vi.spyOn(Client.prototype,'end').mockImplementation(function(this:any){return this;});vi.spyOn(Client.prototype,'destroy').mockImplementation(function(this:any){return this;});
 vi.spyOn(Client.prototype,'exec').mockImplementation(function(this:any,command:any,callback:any){commands.push(command);const channel:any=new EventEmitter();channel.stderr=new EventEmitter();channel.end=()=>queueMicrotask(()=>{channel.emit('data',Buffer.from(JSON.stringify(command.includes('[/interface/print')?interfaces:resource)));channel.emit('close',0);});callback(undefined,channel);return this;});
});
afterEach(()=>vi.restoreAllMocks());
it('attests pinned switch MAC before fixed read-only FDB commands',async()=>{
 const value=await readPinnedMikrotikSnapshot(connection,['/interface/bridge/host']);expect(value['/interface/bridge/host']).toHaveLength(1);
 expect(commands).toEqual([':put [:serialize to=json [/interface/print as-value]]',':put [:serialize to=json [/interface/bridge/host/print as-value]]']);
});
it('refuses absent pins, changed host keys, and wrong device MAC without reading FDB',async()=>{
 m.find.mockResolvedValue(null);await expect(readPinnedMikrotikSnapshot(connection,['/interface/bridge/host'])).rejects.toThrow('existing SSH');expect(commands).toEqual([]);
 m.find.mockResolvedValue({value:{sha256:'b'.repeat(64),mac:'22:33:44:55:66:77'}});await expect(readPinnedMikrotikSnapshot(connection,['/interface/bridge/host'])).rejects.toThrow('SSH unavailable');expect(commands).toEqual([]);
 m.find.mockResolvedValue({value:{sha256:fingerprint,mac:'22:33:44:55:66:88'}});await expect(readPinnedMikrotikSnapshot(connection,['/interface/bridge/host'])).rejects.toThrow('identity mismatch');expect(commands).toHaveLength(1);
});
it('never allows arbitrary paths, public hosts, or missing credentials',async()=>{
 for(const candidate of [{...connection,baseUrl:'https://8.8.8.8'},{...connection,credentials:{}}])await expect(readPinnedMikrotikSnapshot(candidate,['/interface'])).rejects.toThrow('Invalid');
 await expect(readPinnedMikrotikSnapshot(connection,['/system/reboot' as any])).rejects.toThrow('Invalid');expect(commands).toEqual([]);
});
it('destroys and releases a stalled switch session within the total deadline',async()=>{
 vi.useFakeTimers();vi.mocked(Client.prototype.exec).mockImplementation(()=>undefined);const pending=readPinnedMikrotikSnapshot(connection,['/interface/bridge/host'],500).catch(error=>error.message);
 try{await vi.advanceTimersByTimeAsync(501);expect(await pending).toBe('Managed switch deadline exceeded');expect(Client.prototype.destroy).toHaveBeenCalled();}finally{vi.useRealTimers();}
});

it('accepts the actual singleton RouterOS resource map without treating it as a malformed collection',async()=>{resource={'cpu-load':3,'total-memory':536870912};const value=await readPinnedMikrotikSnapshot(connection,['/system/resource']);expect(value['/system/resource']).toEqual([resource]);});
