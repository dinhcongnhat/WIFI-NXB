import {expect,it} from 'vitest';
import {campaignDestinationHosts,destinationDomainPlan,publicDestinationHost} from '@/lib/network/portal-walled-garden-destinations';
const now=new Date('2026-11-10T10:00:00Z');
const campaign={id:'c',ssid:'Guest',active:true,startTime:'2026-11-10T00:00:00Z',endTime:'2026-11-11T00:00:00Z',template:{publishedRevision:{}},redirectUrl:'https://shop.example.org/start'};
const wlan={_id:'w',name:'Guest',enabled:true,security:'open',is_guest:true};
it('selects only active unambiguous campaigns on owned guest WLANs, and all explicit policy targets',()=>{
 expect(campaignDestinationHosts([campaign],[wlan],[{wlanId:'w',originalGuest:false}],'s',now,'s')).toEqual(['shop.example.org']);
 expect(campaignDestinationHosts([campaign],[wlan],[],'s',now,'s')).toEqual([]);
 expect(campaignDestinationHosts([campaign,{...campaign,id:'other'}],[wlan],[{wlanId:'w',originalGuest:false}],'s',now,'s')).toEqual([]);
 expect(campaignDestinationHosts([{...campaign,redirectPolicy:{version:1,mode:'schedule',targets:[{id:'a',url:'https://a.example.org',startTime:'10:00',endTime:'11:00'},{id:'b',url:'https://b.example.org',startTime:'11:00',endTime:'12:00'}]}}],[wlan],[{wlanId:'w',originalGuest:false}],'s',now,'s')).toEqual(['a.example.org','b.example.org']);
});
it('excludes private, wildcard, credential, portal/admin and captive probe destinations',()=>{
 for(const url of ['http://10.0.0.1','https://127.1','https://[::1]','https://printer.local','https://internal','https://*.example.org','https://user:pass@example.org','https://wifi.example.org/a','https://admin.example.org','https://connectivitycheck.gstatic.com','https://google.com','https://captive.apple.com','ftp://shop.example.org'])expect(()=>publicDestinationHost(url,['wifi.example.org','admin.example.org'])).toThrow();
 expect(publicDestinationHost('https://SHOP.example.org/path',[])).toBe('shop.example.org');
});
it('adds and retires only owned exact domains while preserving manual and portal entries',()=>{
 const settings={allowed_subnet_1:'wifi.example.org',allowed_subnet_2:'old.example.org',allowed_subnet_3:'manual.example.org'};
 expect(destinationDomainPlan(settings,['new.example.org','manual.example.org'],[{field:'allowed_subnet_2',value:'old.example.org'}])).toEqual({patch:{allowed_subnet_2:'new.example.org'},entries:[{field:'allowed_subnet_2',value:'new.example.org'}]});
 expect(destinationDomainPlan({...settings,allowed_subnet_2:'edited.example.org'},[],[{field:'allowed_subnet_2',value:'old.example.org'}])).toEqual({patch:{},entries:[]});
 expect(destinationDomainPlan(settings,[],[{field:'allowed_subnet_2',value:'old.example.org'}])).toEqual({patch:{allowed_subnet_2:''},entries:[]});
});
it('rejects non-public destination DNS addresses without converting them into allowances',async()=>{
 const {isPublicDestinationIPv4}=await import('@/lib/network/portal-walled-garden-destinations');
 for(const ip of ['10.0.0.1','100.64.1.1','127.0.0.1','169.254.1.1','172.31.1.1','192.168.1.1','192.88.99.1','198.18.0.1','203.0.113.1','224.0.0.1','::1'])expect(isPublicDestinationIPv4(ip)).toBe(false);
 expect(isPublicDestinationIPv4('93.184.215.14')).toBe(true);
});
it('accepts public IPv6 DNS while rejecting local, mapped, transition and documentation ranges',async()=>{
 const {isPublicDestinationAddress}=await import('@/lib/network/portal-walled-garden-destinations');
 expect(isPublicDestinationAddress('2606:4700::1111')).toBe(true);expect(isPublicDestinationAddress('2001:4860:4860::8888')).toBe(true);
 for(const ip of ['::1','::ffff:10.0.0.1','fe80::1','fc00::1','2001:db8::1','2002:a00:1::1','3fff::1'])expect(isPublicDestinationAddress(ip)).toBe(false);
});
