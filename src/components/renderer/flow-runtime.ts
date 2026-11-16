import { flowNode, GATE_SCREENS, type DesignVariant, type GateScreenId, type RenderMode, type ScreenId } from '@/lib/template-document';
import type { PortalParams } from '@/types';
import type { AttendanceSessionDto } from '@/types/attendance';

export interface AttendanceContext { session: AttendanceSessionDto; isAlreadyRegistered: boolean }
export type SimulationOutcome = 'success' | 'error' | 'wait';
export class GateActionError extends Error {
  constructor(message: string, public code?: string, public requiredField?: string) { super(message); }
}
export const MOCK_ATTENDANCE_SESSION: AttendanceSessionDto = {
  id:'preview-meeting', name:'Cuộc họp minh họa', unifiSite:'preview', ssid:'WiFi Demo', targetApMacs:[],
  formSchema:[{id:'fullname',label:'Họ và tên',type:'text',required:true},{id:'department',label:'Phòng ban / Đơn vị',type:'text',required:true}],
  nameFieldKey:'fullname',idFieldKey:'fullname',dialogTitle:'Điểm danh cuộc họp',confirmButtonText:'Xác nhận điểm danh',successMessage:'Điểm danh thành công.',
  warningThresholdMinutes:15,status:'ACTIVE',startTime:'2020-01-01T00:00:00Z',endTime:'2099-01-01T00:00:00Z',createdAt:'2020-01-01T00:00:00Z',updatedAt:'2020-01-01T00:00:00Z',
};
export function nextFlowScreen(design: DesignVariant, completed: GateScreenId[], attendance?: AttendanceContext): ScreenId {
  return GATE_SCREENS.find(screen => {
    const node = flowNode(design,screen);
    return node && !node.hidden && node.element.enabled && !completed.includes(screen) &&
      // READY sessions are valid inside their configured time window too. The
      // runtime deliberately resolves both READY and ACTIVE sessions, so the
      // renderer must not silently skip attendance for a READY meeting.
      (screen !== 'attendance_gate' || (!!attendance && ['READY', 'ACTIVE'].includes(attendance.session.status) && !attendance.isAlreadyRegistered));
  }) || 'portal';
}
export function completeFlowGate(completed:GateScreenId[],screen:GateScreenId,reason?:'guest'):GateScreenId[]{
  const finished:GateScreenId[]=reason==='guest'&&screen==='attendance_gate'?['attendance_gate','announcement']:[screen];
  return Array.from(new Set([...completed,...finished]));
}
/** The only gate API mutation boundary. Editing and simulation always resolve locally. */
export async function gateAction({screen,mode,params,portalSessionId,session,answers,skipAttendance=false,request=fetch}: {
  screen:GateScreenId;mode:RenderMode;params:Partial<PortalParams>;portalSessionId?:string;session?:AttendanceSessionDto;
  answers?:Record<string,unknown>;skipAttendance?:boolean;request?:typeof fetch;
}): Promise<void> {
  if (mode !== 'live' || screen === 'announcement') return;
  if (!portalSessionId) throw new Error('Thiếu phiên kết nối. Vui lòng tải lại trang.');
  if (screen === 'attendance_gate' && !session) throw new Error('Không có cuộc họp đang hoạt động.');
  const response = await request(screen === 'video_gate' ? '/api/video-complete' : skipAttendance ? '/api/attendance/portal/skip' : '/api/attendance/portal/submit', {
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(screen === 'video_gate' ? {portalSessionId,mac:params.mac || ''} : {
      portalSessionId,sessionId:session!.id,ssid:params.ssid || session!.ssid,apMac:params.apMac,mac:params.mac || '',ip:params.ip,...(skipAttendance?{}:{answers:answers || {}}),
    }),
  });
  const json = await response.json();
  if (!response.ok || !json.success) throw new GateActionError(
    json.error || 'Không thể hoàn tất. Vui lòng thử lại.',
    typeof json.code === 'string' ? json.code : undefined,
    typeof json.requiredField === 'string' ? json.requiredField : undefined,
  );
}

/** Preparation starts a server-owned wait, without consenting to native WiFi access. */
export async function startGateVideo(mode:RenderMode,params:Partial<PortalParams>,portalSessionId?:string,request:typeof fetch=fetch):Promise<number>{
 if(mode!=='live')return 0;
 if(!portalSessionId)throw new Error('Thiếu phiên kết nối. Vui lòng tải lại trang.');
 const response=await request('/api/video-start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({portalSessionId,mac:params.mac||''})});
 const body=await response.json();
 if(!response.ok||!body.success)throw new Error(body.error||'Không thể chuẩn bị quảng cáo. Vui lòng thử lại.');
 if(typeof body.remainingMs!=='number'||!Number.isFinite(body.remainingMs)||body.remainingMs<0)throw new Error('Không xác minh được thời gian quảng cáo. Vui lòng tải lại trang.');
 return body.remainingMs;
}
