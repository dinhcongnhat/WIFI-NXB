import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  clients: vi.fn(),
  devices: vi.fn(),
  login: vi.fn(),
  settingsStore: new Map<string, any>(),
  db: {
    admin: { findUnique: vi.fn() },
    attendanceSession: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
    },
    attendanceRegistration: {
      create: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
    },
    attendanceInterval: {
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    attendanceLog: {
      create: vi.fn(),
      deleteMany: vi.fn(),
    },
    attendanceUnregisteredClient: {
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
    template: { findUnique: vi.fn(), findFirst: vi.fn() },
    campaign: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
    systemSetting: {
      findUnique: vi.fn(async ({ where }: any) => {
        const val = mocks.settingsStore.get(where.key);
        return val ? { key: where.key, value: val } : null;
      }),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const val = mocks.settingsStore.has(where.key) ? update.value : create.value;
        mocks.settingsStore.set(where.key, val);
        return { key: where.key, value: val };
      }),
    },
    wifiUser: { upsert: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(async () => 1),
  },
  redis: {
    get: vi.fn(async () => null),
    set: vi.fn(async () => 'OK'),
    publish: vi.fn(async () => 1),
  },
}));

vi.mock('@/lib/prisma', () => ({ prisma: mocks.db }));
// Room AP reads agree with the controller rows supplied by each scenario.
vi.mock('@/lib/attendance/live-presence', async () => {
  const { observedClients } = await import('@/lib/attendance/observations');
  return { readRoomAttendancePresence: async (input: { clients: any[]; devices: any[] }) => ({ clients: observedClients(input.clients, input.devices), healthy: true }) };
});
vi.mock('@/lib/auth', () => ({ authenticateRequest: mocks.auth }));
// Attendance needs a verified network (security audit F-c1aba02a01): the controller agrees with the database here.
vi.mock('@/lib/network/campaign-hotspot', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/network/campaign-hotspot')>(),
  inspectUnifiPortal: async (context: any) => {
    const [{ resolvePortalRuntime }, { prisma }] = await Promise.all([import('@/lib/attendance/runtime'), import('@/lib/prisma')]);
    const runtime = await resolvePortalRuntime(prisma as any, context);
    return { liveVerified: false, campaign: { id: runtime.campaign?.id }, connectionId: 'test-controller', resolvedApMac: context.apMac };
  },
}));
vi.mock('@/lib/redis', () => ({
  redis: mocks.redis,
  isVideoWatched: vi.fn(async () => true),
  setVideoWatched: vi.fn(async () => undefined),
}));
vi.mock('@/lib/settings', () => ({
  getUnifiConfig: async () => ({
    controllerUrl: 'https://controller.test',
    username: 'admin',
    password: 'secret',
    site: 'default',
  }),
  getUnifiClientFromRequest: vi.fn(async () => {
    throw new Error('Controller unavailable in isolated route test');
  }),
}));
vi.mock('@/lib/unifi', () => ({
  UnifiClient: class {
    login = mocks.login;
    getClients = mocks.clients;
    getDevices = mocks.devices;
  },
}));

import { GET as portal } from '@/app/api/portal/route';
import { POST as submit } from '@/app/api/attendance/portal/submit/route';
import { POST as createSession } from '@/app/api/attendance/sessions/route';
import { PATCH as updateSession } from '@/app/api/attendance/sessions/[id]/route';
import { runAttendanceMonitorTick } from '@/lib/attendance/monitor';
import { OPEN_ENDED_MEETING_END_ISO } from '@/lib/attendance/session-validation';
import { DEFAULT_FORM_FIELDS } from '@/lib/attendance/constants';
import { MEETING_ROOM_APS, MEETING_ROOM_SSID } from '@/lib/attendance/meeting-settings';

const req = (url: string, method = 'GET', body?: unknown) =>
  new NextRequest(
    `http://localhost${url}`,
    body === undefined
      ? { method }
      : {
          method,
          body: JSON.stringify(body),
          headers: { 'content-type': 'application/json' },
        }
  );

const readyTemplate = {
  id: 'tpl-meeting',
  name: 'Mẫu điểm danh họp',
  publishedRevisionId: 'rev-1',
  publishedRevision: {
    id: 'rev-1',
    layoutJson: {
      elements: [{ id: 'g', type: 'attendance_gate', enabled: true }],
    },
  },
};

describe('meeting attendance new policies (early check-in, break time, open-ended & retroactive end verification)', () => {
  let sessionState: any;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('PORTAL_SOURCE_BINDING_ENABLED','false');
    vi.useFakeTimers();
    mocks.settingsStore.clear();
    mocks.auth.mockReturnValue({ id: 'admin-1', username: 'admin', role: 'SUPERADMIN' });
    mocks.db.admin.findUnique.mockResolvedValue({ id: 'admin-1', username: 'admin', role: 'SUPERADMIN', disabled: false });
    mocks.db.template.findUnique.mockResolvedValue(readyTemplate);
    mocks.db.campaign.findMany.mockResolvedValue([]);
    mocks.db.campaign.findFirst.mockResolvedValue(null);
    mocks.db.$transaction.mockImplementation(async (fn: any) => fn(mocks.db));
    mocks.login.mockResolvedValue(true);
    mocks.devices.mockResolvedValue(
      MEETING_ROOM_APS.map((ap) => ({ mac: ap.mac, name: ap.name, type: 'uap', state: 1 }))
    );
    mocks.clients.mockResolvedValue([]);

    sessionState = null;

    mocks.db.attendanceSession.create.mockImplementation(async ({ data }: any) => {
      sessionState = {
        id: 'session-1',
        ...data,
        template: readyTemplate,
        campaign: null,
        registrations: [],
        logs: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      return sessionState;
    });

    mocks.db.attendanceSession.findMany.mockImplementation(async () => (sessionState ? [sessionState] : []));
    mocks.db.attendanceSession.findFirst.mockImplementation(async () => sessionState);
    mocks.db.attendanceSession.findUnique.mockImplementation(async () => sessionState);
    mocks.db.attendanceSession.update.mockImplementation(async ({ data }: any) => {
      Object.assign(sessionState, data, { updatedAt: new Date() });
      return sessionState;
    });

    mocks.db.attendanceRegistration.findMany.mockImplementation(async ({ where }: any) => {
      if (!sessionState) return [];
      return sessionState.registrations.filter((r: any) => !where?.sessionId || r.sessionId === where.sessionId);
    });
    mocks.db.attendanceRegistration.findUnique.mockImplementation(async ({ where }: any) => {
      if (!sessionState) return null;
      if (where?.id) return sessionState.registrations.find((r: any) => r.id === where.id) || null;
      const identity = where?.sessionId_identityValue?.identityValue;
      return sessionState.registrations.find((r: any) => r.identityValue === identity) || null;
    });
    mocks.db.attendanceRegistration.findFirst.mockImplementation(async ({ where }: any) => {
      if (!sessionState) return null;
      return sessionState.registrations.find((r: any) => r.primaryMac === where?.primaryMac) || null;
    });
    mocks.db.attendanceRegistration.create.mockImplementation(async ({ data }: any) => {
      const reg = {
        id: `reg-${sessionState.registrations.length + 1}`,
        totalPresentSeconds: 0,
        totalAbsentSeconds: 0,
        totalUnknownSeconds: 0,
        attendanceRatePercent: 0,
        warningCount: 0,
        absentStartedAt: null,
        currentApMac: null,
        currentRssi: null,
        ...data,
        intervals: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      sessionState.registrations.push(reg);
      return reg;
    });
    mocks.db.attendanceRegistration.update.mockImplementation(async ({ where, data }: any) => {
      const reg = sessionState.registrations.find((r: any) => r.id === where.id);
      Object.assign(reg, data, { updatedAt: new Date() });
      return reg;
    });

    let intervalSeq = 0;
    mocks.db.attendanceInterval.create.mockImplementation(async ({ data }: any) => {
      const reg = sessionState.registrations.find((r: any) => r.id === data.registrationId);
      const interval = {
        id: `int-${++intervalSeq}`,
        leftAt: null,
        durationSeconds: null,
        ...data,
      };
      reg.intervals.push(interval);
      return interval;
    });
    mocks.db.attendanceInterval.update.mockImplementation(async ({ where, data }: any) => {
      for (const reg of sessionState.registrations) {
        const interval = reg.intervals.find((i: any) => i.id === where.id);
        if (interval) {
          Object.assign(interval, data);
          return interval;
        }
      }
      return null;
    });
    mocks.db.attendanceInterval.deleteMany.mockImplementation(async ({ where }: any) => {
      for (const reg of sessionState.registrations) {
        reg.intervals = reg.intervals.filter((i: any) => i.id !== where.id);
      }
      return { count: 1 };
    });
    mocks.db.attendanceLog.create.mockImplementation(async ({ data }: any) => {
      if (sessionState) sessionState.logs.push(data);
      return data;
    });
    mocks.db.attendanceLog.deleteMany.mockImplementation(async ({ where }: any) => {
      if (sessionState && where?.createdAt?.gt) {
        sessionState.logs = sessionState.logs.filter((l: any) => l.createdAt <= where.createdAt.gt);
      }
      return { count: 1 };
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('allows creating an open-ended session without endTime, supports early portal check-in at 08:00 for an 08:30 meeting, pauses during a 15m break, and verifies 08:30-12:00 when ended retroactively in the evening', async () => {
    // 1. At 07:55, Admin creates a meeting starting at 08:30 without specifying endTime
    const t0755 = new Date('2026-11-05T00:55:00.000Z'); // 07:55 ICT
    const t0800 = new Date('2026-11-05T01:00:00.000Z'); // 08:00 ICT
    const t0815 = new Date('2026-11-05T01:15:00.000Z'); // 08:15 ICT
    const t0830 = new Date('2026-11-05T01:30:00.000Z'); // 08:30 ICT (Official Start)
    const t0930 = new Date('2026-11-05T02:30:00.000Z'); // 09:30 ICT (Break Start)
    const t0935 = new Date('2026-11-05T02:35:00.000Z'); // 09:35 ICT (Mid-break)
    const t0945 = new Date('2026-11-05T02:45:00.000Z'); // 09:45 ICT (Break End)
    const t1200 = new Date('2026-11-05T05:00:00.000Z'); // 12:00 ICT (Actual Meeting End)
    const t1230 = new Date('2026-11-05T05:30:00.000Z'); // 12:30 ICT (Attendee leaves seat)
    const t1245 = new Date('2026-11-05T05:45:00.000Z'); // 12:45 ICT (Attendee absent after meeting)
    const t2000 = new Date('2026-11-05T13:00:00.000Z'); // 20:00 ICT (Admin remembers to end meeting)

    vi.setSystemTime(t0755);
    const createRes = await createSession(
      req('/api/attendance/sessions', 'POST', {
        name: 'Hội nghị Giao ban',
        formSchema:[...DEFAULT_FORM_FIELDS,{id:'employee_code',type:'text',label:'Mã nhân viên',required:true}],
        idFieldKey:'employee_code',
        location: 'Phòng họp Tầng 11',
        templateId: 'tpl-meeting',
        ssid: MEETING_ROOM_SSID,
        unifiSite: 'default',
        targetApMacs: MEETING_ROOM_APS.map((ap) => ap.mac),
        startTime: t0830.toISOString(),
        warningThresholdMinutes: 10,
        status: 'READY',
        attendanceEnabled: true,
      })
    );
    expect(createRes.status).toBe(200);
    const createdBody = await createRes.json();
    expect(createdBody.success).toBe(true);
    expect(sessionState.endTime.toISOString()).toBe(OPEN_ENDED_MEETING_END_ISO);

    // 2. At 08:00 (30 minutes before startTime), attendee connects to room WiFi and opens portal
    vi.setSystemTime(t0800);
    const apMac = MEETING_ROOM_APS[0].mac;
    const attendeeMac = 'aa:bb:cc:11:22:33';
    const portalRes = await portal(
      req(`/api/portal?unifiSite=default&ssid=${encodeURIComponent(MEETING_ROOM_SSID)}&apMac=${encodeURIComponent(apMac)}&mac=${attendeeMac}`)
    );
    expect(portalRes.status).toBe(200);
    const portalData = (await portalRes.json()).data;
    expect(portalData.attendanceSession?.id).toBe('session-1');

    // Attendee submits attendance form at 08:00
    const submitRes = await submit(
      req('/api/attendance/portal/submit', 'POST', {
        sessionId: 'session-1',
        portalSessionId: portalData.portalSessionId,
        ssid: MEETING_ROOM_SSID,
        apMac,
        mac: attendeeMac,
        answers: { fullname: 'Nguyễn Văn A', department: 'Ban Biên tập', employee_code: 'NV001' },
      })
    );
    expect(submitRes.status).toBe(200);
    const submitData = (await submitRes.json()).data;
    expect(submitData.isPreStart).toBe(true);
    expect(submitData.scheduledStartTime).toBe(t0830.toISOString());

    // Official registration start time and initial interval joinedAt must be clamped to 08:30
    const reg = sessionState.registrations[0];
    expect(reg.firstSeenAt).toEqual(t0830);
    expect(reg.lastSeenAt).toEqual(t0830);
    expect(reg.intervals[0].joinedAt).toEqual(t0830);

    // At 08:15 (still before 08:30), monitor tick does not start counting or penalizing
    vi.setSystemTime(t0815);
    await runAttendanceMonitorTick();
    expect(reg.totalPresentSeconds).toBe(0);
    expect(sessionState.status).toBe('READY');

    // 3. At 08:30, official meeting time begins; attendee stays connected on WiFi without re-registering
    mocks.clients.mockResolvedValue([
      { mac: attendeeMac, ap_mac: apMac, essid: MEETING_ROOM_SSID, rssi: -48, ip: '192.168.1.50' },
    ]);
    vi.setSystemTime(t0830);
    await runAttendanceMonitorTick();
    expect(sessionState.status).toBe('ACTIVE');

    // At 09:30 (60 minutes into meeting), attendee has 3600s presence
    vi.setSystemTime(t0930);
    await runAttendanceMonitorTick();
    expect(reg.totalPresentSeconds).toBe(3600);
    expect(reg.totalAbsentSeconds).toBe(0);

    // 4. At 09:30, Admin clicks "Giải lao" and configures a 15-minute break (09:30 - 09:45)
    const breakRes = await updateSession(
      req('/api/attendance/sessions/session-1', 'PATCH', { breakDurationMinutes: 15 }),
      { params: Promise.resolve({ id: 'session-1' }) }
    );
    expect(breakRes.status).toBe(200);
    const breakData = (await breakRes.json()).data;
    expect(breakData.breaks).toHaveLength(1);
    expect(breakData.breaks[0]).toMatchObject({
      startedAt: t0930.toISOString(),
      endedAt: t0945.toISOString(),
      durationMinutes: 15,
    });

    // At 09:35 (during break), attendee steps out of the room (disconnected from AP)
    mocks.clients.mockResolvedValue([]);
    vi.setSystemTime(t0935);
    await runAttendanceMonitorTick();
    // Must NOT mark attendee absent or accumulate presence/absence during break
    expect(reg.status).toBe('PRESENT');
    expect(reg.totalPresentSeconds).toBe(3600);
    expect(reg.totalAbsentSeconds).toBe(0);

    // Attendee returns before break ends at 09:45 and continues meeting until 12:30
    mocks.clients.mockResolvedValue([
      { mac: attendeeMac, ap_mac: apMac, essid: MEETING_ROOM_SSID, rssi: -50, ip: '192.168.1.50' },
    ]);
    vi.setSystemTime(t1230);
    await runAttendanceMonitorTick();
    // At 12:30 (before retroactive end): 08:30 -> 12:30 is 4 hours (14400s) minus 15m break (900s) = 13500s
    expect(reg.totalPresentSeconds).toBe(13500);

    // At 12:30, attendee leaves the building (disconnects), and at 12:45 monitor sees them absent > 10m threshold
    mocks.clients.mockResolvedValue([]);
    // The meeting room holds a short roaming gap (60s) before confirming absence.
    const t1231 = new Date(t1230.getTime() + 61000);
    vi.setSystemTime(t1231);
    // Advance updatedAt so monitor processes tick
    reg.updatedAt = new Date(t1231.getTime() - 1000);
    await runAttendanceMonitorTick();
    expect(reg.status).toBe('TEMPORARY_ABSENT');

    vi.setSystemTime(t1245);
    reg.updatedAt = new Date(t1245.getTime() - 1000);
    await runAttendanceMonitorTick();
    expect(reg.status).toBe('ALERT_ABSENT');
    expect(reg.warningCount).toBe(1);

    // 5. At 20:00 in the evening, Admin remembers to end the session and selects 12:00 in the End Session dialog
    vi.setSystemTime(t2000);
    const endRes = await updateSession(
      req('/api/attendance/sessions/session-1', 'PATCH', {
        status: 'ENDED',
        endTime: t1200.toISOString(),
      }),
      { params: Promise.resolve({ id: 'session-1' }) }
    );
    expect(endRes.status).toBe(200);
    const endedData = (await endRes.json()).data;

    // Session endedAt and endTime must be 12:00
    expect(endedData.status).toBe('ENDED');
    expect(new Date(endedData.endedAt).toISOString()).toBe(t1200.toISOString());
    expect(new Date(endedData.endTime).toISOString()).toBe(t1200.toISOString());

    // Attendee's excess time after 12:00 (and post-12:00 absence/warning) must be discarded!
    // Official window: 08:30 -> 12:00 = 210 minutes (12600s) minus 15m break (900s) = 195 minutes (11700s)
    expect(reg.firstSeenAt).toEqual(t0830);
    expect(reg.lastSeenAt).toEqual(t1200);
    expect(reg.totalPresentSeconds).toBe(11700);
    expect(reg.totalAbsentSeconds).toBe(0);
    expect(reg.warningCount).toBe(0);
    expect(reg.status).toBe('PRESENT');
    expect(reg.intervals).toHaveLength(1);
    expect(reg.intervals[0].joinedAt).toEqual(t0830);
    expect(reg.intervals[0].leftAt).toEqual(t1200);
    expect(reg.intervals[0].durationSeconds).toBe(11700);

    // 24/11: an ended meeting's end time can be moved EARLIER and the report is re-trimmed.
    const t1100 = new Date(t1200.getTime() - 3600000);
    const later = await updateSession(req('/api/attendance/sessions/session-1', 'PATCH', { status: 'ENDED', endTime: new Date(t1200.getTime() + 60000).toISOString() }), { params: Promise.resolve({ id: 'session-1' }) });
    expect(later.status).toBe(409);
    const earlier = await updateSession(req('/api/attendance/sessions/session-1', 'PATCH', { status: 'ENDED', endTime: t1100.toISOString() }), { params: Promise.resolve({ id: 'session-1' }) });
    expect(earlier.status).toBe(200);
    const re = (await earlier.json()).data;
    expect(new Date(re.endedAt).toISOString()).toBe(t1100.toISOString());
    expect(reg.intervals[0].leftAt).toEqual(t1100);
    expect(reg.totalPresentSeconds).toBe(11700 - 3600);
    expect(reg.lastSeenAt).toEqual(t1100);
  });

  it('handles edge cases: pre-start departure without false grace presence, break-end offline transition, portal re-submission, and retroactive end state restoration', async () => {
    const t0800 = new Date('2026-11-05T01:00:00.000Z'); // 08:00 ICT
    const t0830 = new Date('2026-11-05T01:30:00.000Z'); // 08:30 ICT
    const t0830_03 = new Date('2026-11-05T01:30:03.000Z'); // 08:30:03 ICT
    const t0830_06 = new Date('2026-11-05T01:30:06.000Z'); // 08:30:06 ICT
    const t0930 = new Date('2026-11-05T02:30:00.000Z'); // 09:30 ICT
    const t0945 = new Date('2026-11-05T02:45:00.000Z'); // 09:45 ICT
    const t0948 = new Date('2026-11-05T02:48:00.000Z'); // 09:48 ICT
    const t1000 = new Date('2026-11-05T03:00:00.000Z'); // 10:00 ICT
    const t1100 = new Date('2026-11-05T04:00:00.000Z'); // 11:00 ICT
    const t1115 = new Date('2026-11-05T04:15:00.000Z'); // 11:15 ICT
    const t1200 = new Date('2026-11-05T05:00:00.000Z'); // 12:00 ICT
    const t1300 = new Date('2026-11-05T06:00:00.000Z'); // 13:00 ICT
    const t1400 = new Date('2026-11-05T07:00:00.000Z'); // 14:00 ICT

    vi.setSystemTime(t0800);
    await createSession(
      req('/api/attendance/sessions', 'POST', {
        name: 'Họp Kiểm thử Biên',
        formSchema:[...DEFAULT_FORM_FIELDS,{id:'employee_code',type:'text',label:'Mã nhân viên',required:true}],
        idFieldKey:'employee_code',
        templateId: 'tpl-meeting',
        ssid: MEETING_ROOM_SSID,
        unifiSite: 'default',
        targetApMacs: MEETING_ROOM_APS.map((ap) => ap.mac),
        startTime: t0830.toISOString(),
        warningThresholdMinutes: 10,
        status: 'READY',
        attendanceEnabled: true,
      })
    );

    const apMac = MEETING_ROOM_APS[0].mac;
    const earlyLeaveMac = 'aa:bb:cc:00:00:01';
    const normalMac = 'aa:bb:cc:00:00:02';

    // Attendee 1 & 2 both check in at 08:00 (before 08:30)
    const pEarly = (await (await portal(req(`/api/portal?unifiSite=default&ssid=${encodeURIComponent(MEETING_ROOM_SSID)}&apMac=${encodeURIComponent(apMac)}&mac=${earlyLeaveMac}`))).json()).data;
    const pMain = (await (await portal(req(`/api/portal?unifiSite=default&ssid=${encodeURIComponent(MEETING_ROOM_SSID)}&apMac=${encodeURIComponent(apMac)}&mac=${normalMac}`))).json()).data;

    const s1 = await submit(
      req('/api/attendance/portal/submit', 'POST', {
        sessionId: 'session-1',
        portalSessionId: pEarly.portalSessionId,
        ssid: MEETING_ROOM_SSID,
        apMac,
        mac: earlyLeaveMac,
        answers: { fullname: 'Rời Trước Giờ', department: 'Phòng A', employee_code: 'NV_EARLY' },
      })
    );
    expect(s1.status).toBe(200);
    const s2 = await submit(
      req('/api/attendance/portal/submit', 'POST', {
        sessionId: 'session-1',
        portalSessionId: pMain.portalSessionId,
        ssid: MEETING_ROOM_SSID,
        apMac,
        mac: normalMac,
        answers: { fullname: 'Tham Dự Chính', department: 'Phòng B', employee_code: 'NV_MAIN' },
      })
    );
    expect(s2.status).toBe(200);

    const earlyReg = sessionState.registrations[0];
    const mainReg = sessionState.registrations[1];

    // Attendee 1 leaves at 08:10 before 08:30; Attendee 2 stays on WiFi
    mocks.clients.mockResolvedValue([
      { mac: normalMac, ap_mac: apMac, essid: MEETING_ROOM_SSID, rssi: -45, ip: '192.168.1.51' },
    ]);

    // Tick at 08:30:03 and 08:30:06: Attendee 1 must NOT get 6s enrollmentGrace presence; must transition to TEMPORARY_ABSENT starting at 08:30:00 with 0s present
    vi.setSystemTime(t0830_03);
    await runAttendanceMonitorTick();
    expect(earlyReg.consecutiveMissCount).toBe(1);
    expect(earlyReg.totalPresentSeconds).toBe(0);

    vi.setSystemTime(t0830_06);
    earlyReg.updatedAt = new Date(t0830_03.getTime());
    mainReg.updatedAt = new Date(t0830_03.getTime());
    await runAttendanceMonitorTick();
    expect(earlyReg.status).toBe('TEMPORARY_ABSENT');
    expect(earlyReg.absentStartedAt).toEqual(t0830);
    expect(earlyReg.totalPresentSeconds).toBe(0);

    // At 09:30, Admin starts a 15m break (09:30 - 09:45)
    vi.setSystemTime(t0930);
    mainReg.updatedAt = new Date(t0930.getTime() - 5000);
    await runAttendanceMonitorTick();
    expect(mainReg.totalPresentSeconds).toBe(3600);

    await updateSession(
      req('/api/attendance/sessions/session-1', 'PATCH', { breakDurationMinutes: 15 }),
      { params: Promise.resolve({ id: 'session-1' }) }
    );

    // During break, Attendee 2 disconnects and is still offline at 09:48 (3 minutes after break ended at 09:45)
    mocks.clients.mockResolvedValue([]);
    vi.setSystemTime(t0948);
    mainReg.updatedAt = new Date(t0930.getTime());
    await runAttendanceMonitorTick();
    // Absence must start at 09:45 (break end), NOT 09:48! So present time remains 3600s and absent time is 180s
    expect(mainReg.status).toBe('TEMPORARY_ABSENT');
    expect(mainReg.absentStartedAt).toEqual(t0945);
    expect(mainReg.totalPresentSeconds).toBe(3600);
    expect(mainReg.totalAbsentSeconds).toBe(180);

    // At 10:00, Attendee 2 re-submits portal form on reconnect -> must preserve firstSeenAt = 08:30 and reopen PRESENT interval
    vi.setSystemTime(t1000);
    const pMainReconnect = (await (await portal(req(`/api/portal?unifiSite=default&ssid=${encodeURIComponent(MEETING_ROOM_SSID)}&apMac=${encodeURIComponent(apMac)}&mac=${normalMac}`))).json()).data;
    const s2Reconnect = await submit(
      req('/api/attendance/portal/submit', 'POST', {
        sessionId: 'session-1',
        portalSessionId: pMainReconnect.portalSessionId,
        ssid: MEETING_ROOM_SSID,
        apMac,
        mac: normalMac,
        answers: { fullname: 'Tham Dự Chính', department: 'Phòng B', employee_code: 'NV_MAIN' },
      })
    );
    expect(s2Reconnect.status).toBe(200);
    expect(mainReg.firstSeenAt).toEqual(t0830);
    expect(mainReg.status).toBe('PRESENT');
    expect(mainReg.absentStartedAt).toBeNull();

    // At 11:00, Attendee 2 is present (3600s before break + 3600s from 10:00-11:00 = 7200s), then disconnects at 11:00
    mocks.clients.mockResolvedValue([
      { mac: normalMac, ap_mac: apMac, essid: MEETING_ROOM_SSID, rssi: -45, ip: '192.168.1.51' },
    ]);
    vi.setSystemTime(t1100);
    mainReg.updatedAt = new Date(t1000.getTime());
    await runAttendanceMonitorTick();
    expect(mainReg.totalPresentSeconds).toBe(7200);

    // Disconnects at 11:00 -> ALERT_ABSENT by 11:15
    mocks.clients.mockResolvedValue([]);
    vi.setSystemTime(t1100);
    mainReg.updatedAt = new Date(t1100.getTime() - 5000);
    await runAttendanceMonitorTick();
    vi.setSystemTime(t1115);
    mainReg.updatedAt = new Date(t1100.getTime());
    await runAttendanceMonitorTick();
    expect(mainReg.status).toBe('ALERT_ABSENT');

    // Reconnects at 13:00 (after actual meeting end 12:00) and stays until 14:00; also a post-meeting visitor registers at 14:00
    mocks.clients.mockResolvedValue([
      { mac: normalMac, ap_mac: apMac, essid: MEETING_ROOM_SSID, rssi: -45, ip: '192.168.1.51' },
    ]);
    vi.setSystemTime(t1300);
    mainReg.updatedAt = new Date(t1115.getTime());
    await runAttendanceMonitorTick();
    vi.setSystemTime(t1400);
    mainReg.updatedAt = new Date(t1300.getTime());
    await runAttendanceMonitorTick();
    expect(mainReg.lastSeenAt).toEqual(t1400);

    const lateMac = 'aa:bb:cc:00:00:03';
    const pLate = (await (await portal(req(`/api/portal?unifiSite=default&ssid=${encodeURIComponent(MEETING_ROOM_SSID)}&apMac=${encodeURIComponent(apMac)}&mac=${lateMac}`))).json()).data;
    const sLate = await submit(
      req('/api/attendance/portal/submit', 'POST', {
        sessionId: 'session-1',
        portalSessionId: pLate.portalSessionId,
        ssid: MEETING_ROOM_SSID,
        apMac,
        mac: lateMac,
        answers: { fullname: 'Khách Sau Giờ Họp', department: 'Phòng C', employee_code: 'NV_LATE' },
      })
    );
    expect(sLate.status).toBe(200);
    const lateVisitor = sessionState.registrations[2];

    // Admin ends session retroactively at 12:00
    const endRes = await updateSession(
      req('/api/attendance/sessions/session-1', 'PATCH', {
        status: 'ENDED',
        endTime: t1200.toISOString(),
      }),
      { params: Promise.resolve({ id: 'session-1' }) }
    );
    expect(endRes.status).toBe(200);

    // Attendee 2 was ABSENT from 11:00 to 12:00, so at 12:00 their lastSeenAt must be 11:00 (not 12:00 or 14:00) and status ALERT_ABSENT
    expect(mainReg.lastSeenAt).toEqual(t1100);
    expect(mainReg.status).toBe('ALERT_ABSENT');
    expect(mainReg.totalPresentSeconds).toBe(7200);
    // Absent: 09:45-10:00 (900s) + 11:00-12:00 (3600s) = 4500s
    expect(mainReg.totalAbsentSeconds).toBe(4500);

    // Late visitor who registered at 14:00 (after 12:00) has 0s presence, 0 warnings, and null firstSeenAt/lastSeenAt
    expect(lateVisitor.totalPresentSeconds).toBe(0);
    expect(lateVisitor.totalAbsentSeconds).toBe(0);
    expect(lateVisitor.warningCount).toBe(0);
    expect(lateVisitor.firstSeenAt).toBeNull();
    expect(lateVisitor.lastSeenAt).toBeNull();
  });

  it('validates break inputs, supports ending a break early, and blocks break changes or invalid endTimes', async () => {
    const t0830 = new Date('2026-11-05T01:30:00.000Z');
    const t0900 = new Date('2026-11-05T02:00:00.000Z');
    const t0907 = new Date('2026-11-05T02:07:00.000Z');

    vi.setSystemTime(t0830);
    await createSession(
      req('/api/attendance/sessions', 'POST', {
        name: 'Họp chuyên đề',
        templateId: 'tpl-meeting',
        ssid: MEETING_ROOM_SSID,
        unifiSite: 'default',
        targetApMacs: MEETING_ROOM_APS.map((ap) => ap.mac),
        startTime: t0830.toISOString(),
        status: 'ACTIVE',
      })
    );

    // Rejects invalid breakDurationMinutes (0 or > 240)
    vi.setSystemTime(t0900);
    const badBreak = await updateSession(
      req('/api/attendance/sessions/session-1', 'PATCH', { breakDurationMinutes: 0 }),
      { params: Promise.resolve({ id: 'session-1' }) }
    );
    expect(badBreak.status).toBe(400);

    // Start a 20-minute break at 09:00
    const startBreak = await updateSession(
      req('/api/attendance/sessions/session-1', 'PATCH', { breakDurationMinutes: 20 }),
      { params: Promise.resolve({ id: 'session-1' }) }
    );
    expect(startBreak.status).toBe(200);

    // End the break early at 09:07 -> clamps break to 7 minutes
    vi.setSystemTime(t0907);
    const endEarly = await updateSession(
      req('/api/attendance/sessions/session-1', 'PATCH', { endBreakNow: true }),
      { params: Promise.resolve({ id: 'session-1' }) }
    );
    expect(endEarly.status).toBe(200);
    const earlyData = (await endEarly.json()).data;
    expect(earlyData.breaks).toHaveLength(1);
    expect(earlyData.breaks[0].endedAt).toBe(t0907.toISOString());
    expect(earlyData.breaks[0].durationMinutes).toBe(7);

    // Rejects ending session with endTime <= startTime
    const badEnd = await updateSession(
      req('/api/attendance/sessions/session-1', 'PATCH', {
        status: 'ENDED',
        endTime: new Date(t0830.getTime() - 60000).toISOString(),
      }),
      { params: Promise.resolve({ id: 'session-1' }) }
    );
    expect(badEnd.status).toBe(400);

    // End session properly at 10:00
    const t1000 = new Date('2026-11-05T03:00:00.000Z');
    vi.setSystemTime(t1000);
    const goodEnd = await updateSession(
      req('/api/attendance/sessions/session-1', 'PATCH', {
        status: 'ENDED',
        endTime: t1000.toISOString(),
      }),
      { params: Promise.resolve({ id: 'session-1' }) }
    );
    expect(goodEnd.status).toBe(200);

    // Rejects modifying breaks on an ENDED session
    const breakAfterEnd = await updateSession(
      req('/api/attendance/sessions/session-1', 'PATCH', { breakDurationMinutes: 10 }),
      { params: Promise.resolve({ id: 'session-1' }) }
    );
    expect(breakAfterEnd.status).toBe(409);
  });
});
