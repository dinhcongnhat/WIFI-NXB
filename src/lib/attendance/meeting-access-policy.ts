export interface MeetingGuestAccessObservation {
  managed:boolean;
  sessionActive:boolean;
  controllerHealthy:boolean;
  apOnline:boolean;
  targetAp:boolean;
  ssidMatches:boolean;
  wlanMatches:boolean;
  stationAuthorized:boolean;
  activeNativeGrantCount:number;
  attendanceStatus:string|null|undefined;
}

/** A fresh, exact meeting association with any live guest grant is enforced: several grants
 * for one MAC must not exempt it (F-9b69a82cb1); unauthorizeGuest revokes them all by MAC. */
export function shouldRevokeMeetingGuestAccess(e:MeetingGuestAccessObservation):boolean{
  return e.managed&&e.sessionActive&&e.controllerHealthy&&e.apOnline&&e.targetAp
    &&e.ssidMatches&&e.wlanMatches&&e.stationAuthorized&&e.activeNativeGrantCount>=1
    &&e.attendanceStatus==null;
}

/** Attendance warnings describe presence; an existing registration keeps admission. */
export function meetingAttendanceComplete(status:string|null|undefined):boolean{
  return typeof status==='string';
}
