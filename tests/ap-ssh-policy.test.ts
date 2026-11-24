import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({find:vi.fn(),create:vi.fn()}));
vi.mock('@/lib/prisma',()=>({prisma:{systemSetting:{findUnique:m.find,create:m.create}}}));
import {guestMacDeleteInput,purgeApGuestMac,readManagedApSnapshot} from '@/lib/network/ap-ssh';
const input={connectionId:'conn',site:'s1',apMac:'22:33:44:55:66:77',host:'192.168.0.80',username:'admin',password:'secret',mac:'aa:bb:cc:dd:ee:ff'};
beforeEach(()=>vi.resetAllMocks());
it('uses only a canonical unicast MAC as fixed-command stdin',()=>{
 expect(guestMacDeleteInput('AA:BB:CC:DD:EE:FF')).toBe('del guest_authorized_mac aa:bb:cc:dd:ee:ff\n');
 for(const mac of ['aa; reboot','aa:bb:cc:dd:ee:ff\nflush','ff:ff:ff:ff:ff:ff'])expect(()=>guestMacDeleteInput(mac)).toThrow();
});
it('rejects public or injected SSH destinations before reading credentials or opening a connection',async()=>{
 for(const host of ['8.8.8.8','172.32.0.1','127.0.0.1','192.168.0.80; reboot'])await expect(purgeApGuestMac({...input,host})).rejects.toThrow('Invalid managed AP connection');
 expect(m.find).not.toHaveBeenCalled();
});
it('refuses a malformed persisted SSH host identity before connecting',async()=>{
 m.find.mockResolvedValue({value:{sha256:'invalid'}});await expect(purgeApGuestMac(input)).rejects.toThrow('Invalid AP SSH host identity');
});

afterEach(()=>vi.restoreAllMocks());
it('CAPPORT refuses a pin deleted before snapshot without connecting or writing a replacement',async()=>{
 const {Client}=require('ssh2');const connect=vi.spyOn(Client.prototype,'connect').mockImplementation(()=>{throw Error('SSH must not open');});
 m.find.mockResolvedValue(null);
 await expect(readManagedApSnapshot({...input,requirePinned:true})).rejects.toThrow('Managed AP requires an existing SSH host identity');
 expect(connect).not.toHaveBeenCalled();expect(m.create).not.toHaveBeenCalled();
});
it('detects the guest forwarding set from `ipset list -n` (absent on APs without a guest VAP)',async()=>{
 const {hasGuestAuthorizedSet}=await import('@/lib/network/ap-ssh');
 expect(hasGuestAuthorizedSet('guest_pre_allow\nguest_restricted\nguest_authorized_mac\n')).toBe(true);
 expect(hasGuestAuthorizedSet('')).toBe(false);expect(hasGuestAuthorizedSet('guest_authorized_mac_old\n')).toBe(false);
});
it('parses only the MAC forwarding set and rejects missing or unsupported evidence',async()=>{
 const {parseGuestAuthorizedMacs}=await import('@/lib/network/ap-ssh');
 expect(parseGuestAuthorizedMacs('Name: guest_authorized_mac\nType: hash:mac\nMembers:\nAA:BB:CC:DD:EE:FF\n')).toEqual(['aa:bb:cc:dd:ee:ff']);
 expect(parseGuestAuthorizedMacs('Name: guest_authorized_mac\nType: hash:mac\nMembers:\n')).toEqual([]);
 for(const value of ['', 'Name: other\nType: hash:mac\nMembers:\n', 'Name: guest_authorized_mac\nType: hash:ip\nMembers:\n', 'Name: guest_authorized_mac\nType: hash:mac\nMembers:\ninvalid\n'])expect(()=>parseGuestAuthorizedMacs(value)).toThrow();
});
