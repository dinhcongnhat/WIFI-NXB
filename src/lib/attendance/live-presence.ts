import {resolveConnection} from '@/lib/network/connections';
import {hotspotClient,controllerRows} from '@/lib/network/campaign-hotspot';
import {readManagedApAttendanceStations} from '@/lib/network/ap-ssh';
import {isGatewaySsid} from '@/lib/network/hotspot-gateway';
import {observedClients,normalizedMac,onlineAccessPoint} from './observations';
import type {ObservedClient} from './state-machine';

interface RoomSnapshot {
  site: string;
  ssid: string;
  targets: string[];
  devices: any[];
  clients: any[];
  sampledAt?: Date;
}

const maxControllerReportAgeMs = 60_000;

function freshReport(value: unknown, sampledAt: Date): Date | undefined {
  const raw = typeof value === 'string' ? Number(value) : value;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return;
  const ms = raw > 1e12 ? raw : raw * 1000;
  const age = sampledAt.getTime() - ms;
  if (age >= 0 && age <= maxControllerReportAgeMs) return new Date(ms);
}

// A recent station report proves its own association. To infer absence we
// also need the client list to account for every station on the room radios.
function controllerPresence(input: RoomSnapshot, ap: any, sampledAt: Date) {
  if (!freshReport(ap.last_seen ?? ap.lastSeen, sampledAt)) {
    return {clients: [], complete: false};
  }
  const clients = new Map<string, ObservedClient>();
  let allRowsFresh = true;
  for (const raw of input.clients) {
    const [row] = observedClients([raw], input.devices);
    if (!row || row.apMac !== normalizedMac(ap.mac) || row.ssid !== input.ssid) continue;
    const reportedAt = freshReport(raw.lastSeen ?? raw.last_seen, sampledAt);
    if (!reportedAt) {
      allRowsFresh = false;
      continue;
    }
    const previous = clients.get(row.mac);
    if (previous) allRowsFresh = false;
    if (!previous?.reportedAt || reportedAt > previous.reportedAt) {
      clients.set(row.mac, {...row, reportedAt});
    }
  }
  const vaps = Array.isArray(ap.vap_table) ? ap.vap_table.filter((v: any) => v?.essid === input.ssid) : [];
  const running = vaps.filter((v: any) => v.up === true && v.state === 'RUN');
  const complete = allRowsFresh &&
    running.length > 0 && vaps.every((v: any) => running.includes(v) || (v.up === false && v.state !== 'RUN')) &&
    running.every((v: any) => Number.isSafeInteger(v.num_sta) && v.num_sta >= 0) &&
    running.reduce((sum: number, v: any) => sum + v.num_sta, 0) === clients.size;
  return {clients: [...clients.values()], complete};
}

async function roomSshSettings(site: string) {
  const connection = await resolveConnection('UNIFI');
  const controller = hotspotClient(connection, site);
  const settings = controllerRows(await controller.siteRequest('get/setting'));
  const mgmt = settings.filter(s => s.key === 'mgmt');
  if (mgmt.length !== 1) throw Error('Attendance SSH configuration unavailable');
  return {
    connectionId: connection.id,
    username: String(mgmt[0].x_ssh_username ?? mgmt[0].ssh_username ?? ''),
    password: String(mgmt[0].x_ssh_password ?? mgmt[0].ssh_password ?? ''),
  };
}

export async function readRoomAttendancePresence(input: RoomSnapshot) {
  const sampledAt = input.sampledAt ?? new Date();
  const credentials = await roomSshSettings(input.site).catch(() => null);
  const reads = await Promise.all(input.targets.map(async mac => {
    const matches = input.devices.filter(d => normalizedMac(d.mac) === mac && onlineAccessPoint(d));
    if (matches.length !== 1) return {clients: [], complete: false};
    const ap = matches[0];
    if (credentials) {
      try {
        const rows = await readManagedApAttendanceStations({
          ...credentials, site: input.site, apMac: mac, host: ap.ip || ap.ipAddress,
          requirePinned: true, deadlineMs: 10000, ssid: input.ssid,
          controllerVaps: ap.vap_table, gateway: isGatewaySsid(input.ssid),
        });
        return {clients: observedClients(rows, input.devices), complete: true};
      } catch {
        console.warn('[attendance-live-presence] Direct AP read failed', {site: input.site, apMac: mac});
      }
    }
    return controllerPresence(input, ap, sampledAt);
  }));
  const healthy = reads.every(read => read.complete);
  const merged = new Map<string, ObservedClient>();
  // Keep an observed departure to another WLAN/AP when room coverage is complete.
  if (healthy) {
    for (const row of observedClients(input.clients, input.devices)) {
      if (row.ssid !== input.ssid || !input.targets.includes(row.apMac ?? '')) merged.set(row.mac, row);
    }
  }
  // Merge older Controller reports first, then direct radio evidence. A
  // roaming station can appear in both lists under different APs.
  const roomClients = reads.flatMap(read => read.clients);
  roomClients.sort((a, b) => (a.reportedAt?.getTime() ?? Number.MAX_SAFE_INTEGER) - (b.reportedAt?.getTime() ?? Number.MAX_SAFE_INTEGER));
  for (const row of roomClients) merged.set(row.mac, row);
  return {clients: [...merged.values()], healthy};
}
