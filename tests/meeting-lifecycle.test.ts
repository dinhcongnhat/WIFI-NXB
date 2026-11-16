import {describe,it,expect,vi} from 'vitest';
import {validateSessionInput,validateSessionRelations} from '@/lib/attendance/session-validation';
const data=(status='READY')=>validateSessionInput({name:'Next meeting',ssid:'WIFI PHÒNG HỌP',status,templateId:'template',startTime:'2027-01-01T01:00:00Z',endTime:'2027-01-01T02:00:00Z'});
const db=(others:any[]=[],settings:any={})=>({template:{findUnique:vi.fn(async()=>({publishedRevision:null}))},campaign:{findUnique:vi.fn()},attendanceSession:{findMany:vi.fn(async()=>others)},systemSetting:{findUnique:vi.fn(async({where}:any)=>({value:settings[where.key]??{manageRoomWifi:true,attendanceEnabled:false}}))}});
describe('managed meeting lifecycle',()=>{
 it('requires a published attendance layout before READY',async()=>{await expect(validateSessionRelations(db() as any,data(),undefined,true,true)).rejects.toThrow('xuất bản');});
 it('reserves the room across disjoint planned times',async()=>{const other={id:'other',name:'Reserved room',ssid:'WIFI PHÒNG HỌP',status:'READY',startTime:new Date('2026-01-01T01:00:00Z'),endTime:new Date('2026-01-01T02:00:00Z'),targetApMacs:['a4:f8:ff:32:b4:b7']};const store=db([other]);store.template.findUnique.mockResolvedValue({publishedRevision:{layoutJson:{elements:[{type:'attendance_gate',enabled:true}]}}} as any);await expect(validateSessionRelations(store as any,data(),undefined,true,true)).rejects.toThrow('Reserved room');});
 it('permits a draft while another meeting owns the room',async()=>{await expect(validateSessionRelations(db([{id:'other'}]) as any,data('DRAFT'),undefined,true,true)).resolves.toBeUndefined();});
});
it('rejects managed READY with attendance disabled',async()=>{await expect(validateSessionRelations(db() as any,data(),undefined,false,true)).rejects.toThrow('Bật điểm danh');});
