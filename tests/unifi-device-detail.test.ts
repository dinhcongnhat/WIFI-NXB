import {beforeEach,describe,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({getDevice:vi.fn(),login:vi.fn(),store:new Map<string,string>()}));
vi.mock('@/lib/settings',()=>({getUnifiClientFromRequest:vi.fn(async()=>({login:m.login,getDevice:m.getDevice,isOfficialApi:()=>false}))}));
vi.mock('@/lib/network/connections',()=>({resolveConnection:vi.fn(async()=>({id:'connection',config:{site:'default'}}))}));
vi.mock('@/lib/redis',()=>({redis:{get:vi.fn(async(k:string)=>m.store.get(k)||null),set:vi.fn(async(k:string,v:string)=>m.store.set(k,v))}}));
import {unifiDeviceDetail} from '@/lib/network/unifi-device-detail';
const mac='aa:bb:cc:dd:ee:ff',req=new Request(`http://localhost/api/unifi/devices/detail?mac=${mac}&siteId=default`);
beforeEach(()=>{vi.clearAllMocks();m.store.clear();m.getDevice.mockResolvedValue({_id:'controller-id',type:'uap',mac,name:'601',state:1,status:'online','system-stats':{cpu:'2',mem:'40'},uplink:{name:'eth0',rx_bytes:100,tx_bytes:20,'rx_bytes-r':125,'tx_bytes-r':25},x_passphrase:'hidden'});});
describe('fresh selected device detail',()=>{
 it('reads the selected AP from the Controller and returns real fields with safe provenance',async()=>{const r=await unifiDeviceDetail(req);expect(m.getDevice).toHaveBeenCalledWith(mac);expect(r.device.meta).toMatchObject({cpuUsage:2,memUsage:40,controllerId:'controller-id',connectionId:'connection',siteId:'default'});expect(r.device.traffic).toMatchObject({downloadBps:1000,uploadBps:200});expect(JSON.stringify(r)).not.toContain('hidden');});
 it('refetches on each read instead of serving a static detail snapshot',async()=>{await unifiDeviceDetail(req);await unifiDeviceDetail(req);expect(m.getDevice).toHaveBeenCalledTimes(2);});
 it('rejects malformed identity and prevents wrong-device responses',async()=>{await expect(unifiDeviceDetail(new Request('http://localhost/api?mac=../../x'))).rejects.toThrow();m.getDevice.mockResolvedValue({type:'uap',mac:'11:22:33:44:55:66'});await expect(unifiDeviceDetail(req)).rejects.toThrow(/khớp/);});
 it('returns absence rather than retaining the previous AP details',async()=>{m.getDevice.mockResolvedValue(null);await expect(unifiDeviceDetail(req)).rejects.toThrow(/tồn tại/);});
});
it('refuses unadopted devices from another Controller',async()=>{m.getDevice.mockResolvedValue({mac,type:'uap',adopted:false});await expect(unifiDeviceDetail(req)).rejects.toThrow(/không thuộc quản lý/);});
