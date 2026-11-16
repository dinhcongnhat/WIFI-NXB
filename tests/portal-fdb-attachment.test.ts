import {expect,it} from 'vitest';
import {uniqueFdbApAttachment} from '@/lib/network/portal-fdb-attachment';
const mac='aa:bb:cc:dd:ee:ff',ap='22:33:44:55:66:88';
const observation=(port='ether1')=>({hosts:[{'mac-address':mac,'on-interface':port,local:false,dynamic:true}],neighbors:[{'mac-address':ap,interface:'ether1'}]});
it('uses only a unique fresh direct AP neighbor on the client FDB port',()=>{
 expect(uniqueFdbApAttachment(mac,[ap],[observation()],100)).toEqual({apMac:ap,observedAt:100});
 expect(uniqueFdbApAttachment(mac,[ap],[observation('ether2')],100)).toBeNull();
});
it('rejects uplinks, stale/static entries and conflicting switch observations',()=>{
 const value=observation();value.neighbors.push({'mac-address':'11:22:33:44:55:66',interface:'ether1'});
 expect(uniqueFdbApAttachment(mac,[ap],[value],100)).toBeNull();
 expect(uniqueFdbApAttachment(mac,[ap],[{...observation(),hosts:[{'mac-address':mac,'on-interface':'ether1',local:false,dynamic:false}]}],100)).toBeNull();
 const other='22:33:44:55:66:99';expect(uniqueFdbApAttachment(mac,[ap,other],[observation(),{hosts:observation().hosts,neighbors:[{'mac-address':other,interface:'ether1'}]}],100)).toBeNull();
});
it('handles RouterOS as-value neighbors with interface arrays and uppercase MACs',()=>{
 const source=observation();source.neighbors=[{'mac-address':ap.toUpperCase(),interface:['ether1','BRIDGE-WIFI']} as any];
 expect(uniqueFdbApAttachment(mac,[ap],[source],100)).toEqual({apMac:ap,observedAt:100});
});
