import type { ObservedClient } from './state-machine';
export interface BreakWindow { startedAt: Date | string; endedAt: Date | string }
export const normalizedMac = (value:unknown) => typeof value==='string'?value.trim().toLowerCase().replace(/-/g,':'):'';
export function onlineAccessPoint(device:any) {
  return device.state===1 || device.isConnected===true || ['online','connected','ONLINE','CONNECTED'].includes(device.status);
}
export function observedClients(clients:any[],devices:any[]): ObservedClient[] {
  return clients.filter(c=>c.isWired!==true && c.is_wired!==true && c.connected!==false && !['offline','disconnected','OFFLINE','DISCONNECTED'].includes(c.status)).map(c=>({
    mac:normalizedMac(c.mac || c.macAddress),ip:c.ip || c.ipAddress,
    apMac:normalizedMac(c.apMac || c.ap_mac || devices.find(d=>(d._id || d.id)===c.uplinkDeviceId)?.mac),
    apName:c.apName || c.ap_name,ssid:c.ssid || c.essid, rssi:c.signal ?? c.rssi,
  })).filter(c=>c.mac);
}
export function mergeBreakWindows(breaks?: BreakWindow[]): Array<[number, number]> {
  if (!breaks?.length) return [];
  const raw = breaks
    .map(b => [new Date(b.startedAt).getTime(), new Date(b.endedAt).getTime()] as [number, number])
    .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s)
    .sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const [s, e] of raw) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  return merged;
}
export function breakOverlapMs(startMs: number, endMs: number, breaks?: BreakWindow[]): number {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || !breaks?.length) return 0;
  let overlap = 0;
  for (const [bs, be] of mergeBreakWindows(breaks)) {
    const oStart = Math.max(startMs, bs);
    const oEnd = Math.min(endMs, be);
    if (oEnd > oStart) overlap += oEnd - oStart;
  }
  return overlap;
}
export function totalBreakMinutes(breaks?: BreakWindow[]): number {
  if (!breaks?.length) return 0;
  const totalMs = mergeBreakWindows(breaks).reduce((sum, [s, e]) => sum + Math.max(0, e - s), 0);
  return totalMs > 0 ? Math.max(1, Math.round(totalMs / 60000)) : 0;
}
export function effectiveDurationSeconds(
  start: Date | string,
  end: Date | string,
  breaks?: BreakWindow[],
  minStart?: Date | string | null,
  maxEnd?: Date | string | null,
): number {
  let startMs = new Date(start).getTime();
  let endMs = new Date(end).getTime();
  if (minStart) {
    const minMs = new Date(minStart).getTime();
    if (Number.isFinite(minMs)) startMs = Math.max(startMs, minMs);
  }
  if (maxEnd) {
    const maxMs = new Date(maxEnd).getTime();
    if (Number.isFinite(maxMs)) endMs = Math.min(endMs, maxMs);
  }
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  const activeMs = (endMs - startMs) - breakOverlapMs(startMs, endMs, breaks);
  return Math.max(0, Math.floor(activeMs / 1000));
}
export function attendanceDurations(
  intervals: Array<{status:string;joinedAt:Date|string;leftAt?:Date|string|null;durationSeconds?:number|null}>,
  firstSeenAt: Date | string | null,
  now: Date,
  breaks?: BreakWindow[],
  sessionStartTime?: Date | string | null,
) {
  if (sessionStartTime && now.getTime() < new Date(sessionStartTime).getTime()) {
    return { totalPresentSeconds: 0, totalUnknownSeconds: 0, totalAbsentSeconds: 0 };
  }
  const seconds = (status: string) =>
    intervals
      .filter(i => i.status === status)
      .reduce((sum, i) => {
        const end = i.leftAt ? new Date(Math.min(now.getTime(), new Date(i.leftAt).getTime())) : now;
        return sum + effectiveDurationSeconds(i.joinedAt, end, breaks, sessionStartTime, now);
      }, 0);
  const present = seconds('PRESENT'), unknown = seconds('UNKNOWN');
  const elapsed = firstSeenAt ? effectiveDurationSeconds(firstSeenAt, now, breaks, sessionStartTime, now) : 0;
  return { totalPresentSeconds: present, totalUnknownSeconds: unknown, totalAbsentSeconds: Math.max(0, elapsed - present - unknown) };
}
