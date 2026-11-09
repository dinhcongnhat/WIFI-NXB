import {describe,it,expect,vi} from 'vitest';
import {reconcileMeetingWifi,type MeetingWifiOwnership,type RoomWifiAdapter} from '@/lib/attendance/meeting-wifi-policy';
function fixture(){
 const state={meeting:false,daily:true,other:'preserved'};
 const adapter:RoomWifiAdapter={read:vi.fn(async()=>({...state})),validate:vi.fn(async()=>{}),desired:(before)=>({...before,meeting:true,daily:false}),write:vi.fn(async(value)=>{Object.assign(state,value);})};
 let owned:MeetingWifiOwnership|null=null;
 const save=vi.fn(async(value:MeetingWifiOwnership|null)=>{owned=value;});
 return {state,adapter,save,owned:()=>owned};
}
describe('durable room WiFi ownership',()=>{
 it('saves baseline before switching and restores only after every overlapping owner leaves',async()=>{const f=fixture();await reconcileMeetingWifi({owners:['one','two'],previous:null,adapter:f.adapter,save:f.save});expect(f.save.mock.invocationCallOrder[0]).toBeLessThan((f.adapter.write as any).mock.invocationCallOrder[0]);await reconcileMeetingWifi({owners:['two'],previous:f.owned(),adapter:f.adapter,save:f.save});expect(f.adapter.write).toHaveBeenCalledTimes(1);expect(f.adapter.write).toHaveBeenCalledTimes(1);await reconcileMeetingWifi({owners:[],previous:f.owned(),adapter:f.adapter,save:f.save});expect(f.state).toEqual({meeting:false,daily:true,other:'preserved'});expect(f.owned()).toBeNull();});
 it('recovers after interruption between snapshot and activation without replacing the baseline',async()=>{const f=fixture();const previous:MeetingWifiOwnership={version:1,owners:['one'],phase:'prepared',before:{meeting:false,daily:true,other:'preserved'},applied:{meeting:true,daily:false,other:'preserved'}};await reconcileMeetingWifi({owners:['one'],previous,adapter:f.adapter,save:f.save});expect(f.owned()?.before).toEqual(previous.before);expect(f.owned()?.phase).toBe('active');});
 it('refuses to overwrite a controller change while restoring',async()=>{const f=fixture();await reconcileMeetingWifi({owners:['one'],previous:null,adapter:f.adapter,save:f.save});f.state.other='admin changed';await expect(reconcileMeetingWifi({owners:[],previous:f.owned(),adapter:f.adapter,save:f.save})).rejects.toThrow('changed');expect(f.adapter.write).toHaveBeenCalledTimes(1);expect(f.owned()).not.toBeNull();});
 it('never writes or acquires ownership when prerequisites are missing',async()=>{const f=fixture();(f.adapter.validate as any).mockRejectedValue(new Error('Daily SSID NXBCTQGST missing'));await expect(reconcileMeetingWifi({owners:['one'],previous:null,adapter:f.adapter,save:f.save})).rejects.toThrow('missing');expect(f.adapter.write).not.toHaveBeenCalled();expect(f.save).not.toHaveBeenCalled();});
});
