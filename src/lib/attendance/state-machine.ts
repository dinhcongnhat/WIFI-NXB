import {
  AttendanceRegistrationStatus,
  AttendanceIntervalStatus,
  AttendanceLogType,
} from '@/types/attendance';

export interface ObservedClient {
  mac: string;
  ip?: string;
  apMac?: string;
  apName?: string;
  ssid?: string;
  rssi?: number;
}

export interface CurrentRegistrationState {
  id: string;
  primaryMac: string;
  displayName: string;
  identityValue: string;
  status: AttendanceRegistrationStatus;
  currentApMac?: string | null;
  lastSeenAt?: Date | null;
  createdAt?: Date | string | null;
  absentStartedAt?: Date | null;
  consecutiveMissCount: number;
  totalPresentSeconds: number;
  totalAbsentSeconds: number;
  totalUnknownSeconds: number;
  warningCount: number;
}

export interface StateTransitionResult {
  registrationId: string;
  newStatus: AttendanceRegistrationStatus;
  currentApMac?: string | null;
  lastSeenAt?: Date | null;
  absentStartedAt?: Date | null;
  consecutiveMissCount: number;
  deltaPresentSeconds: number;
  deltaAbsentSeconds: number;
  deltaUnknownSeconds: number;
  newWarningCount: number;
  shouldOpenInterval?: {
    apMac?: string | null;
    status: AttendanceIntervalStatus;
    joinedAt: Date;
  };
  shouldCloseInterval?: {
    leftAt: Date;
  };
  isNewlyDisconnected?: boolean;
  isNewlyReconnected?: boolean;
  logEvents: Array<{
    type: AttendanceLogType;
    message: string;
    details?: Record<string, any>;
  }>;
}

/**
 * Process single observation cycle for a registration
 */
export function evaluateRegistrationState(
  currentState: CurrentRegistrationState,
  observedClient: ObservedClient | null | undefined, // undefined/null means missing from target APs
  targetApMacs: string[],
  targetSsid: string,
  now: Date,
  warningThresholdMinutes = 15,
  isControllerHealthy = true,
  breaks?: Array<{ startedAt: Date | string; endedAt: Date | string }>
): StateTransitionResult {
  const normTargetAps = targetApMacs.map((m) => m.toLowerCase().trim());
  const normTargetSsid = targetSsid.trim();

  // If controller is unhealthy/error, move to or maintain UNKNOWN without adding to present or absent
  if (!isControllerHealthy) {
    const isFirstUnknown = currentState.status !== 'UNKNOWN';
    return {
      registrationId: currentState.id,
      newStatus: 'UNKNOWN',
      currentApMac: currentState.currentApMac,
      lastSeenAt: currentState.lastSeenAt,
      absentStartedAt: currentState.absentStartedAt,
      consecutiveMissCount: currentState.consecutiveMissCount,
      deltaPresentSeconds: 0,
      deltaAbsentSeconds: 0,
      deltaUnknownSeconds: 10,
      newWarningCount: currentState.warningCount,
      shouldCloseInterval: isFirstUnknown ? { leftAt: now } : undefined,
      shouldOpenInterval: isFirstUnknown ? { status: 'UNKNOWN', joinedAt: now, apMac: currentState.currentApMac } : undefined,
      logEvents: isFirstUnknown
        ? [
            {
              type: 'SYSTEM_SYNC',
              message: `Chưa đủ dữ liệu từ UniFi Controller/AP để xác nhận hiện diện. Tạm chuyển sang Chưa xác định.`,
              details: { previousStatus: currentState.status },
            },
          ]
        : [],
    };
  }

  // Check if client was observed on one of our TARGET APs and TARGET SSID
  const observedAp = observedClient?.apMac?.toLowerCase().trim();
  const observedSsid = observedClient?.ssid?.trim();

  const isPresentOnTarget =
    Boolean(observedClient) &&
    Boolean(observedAp && (normTargetAps.length === 0 || normTargetAps.includes(observedAp))) &&
    (!observedSsid || observedSsid === normTargetSsid);

  const logEvents: StateTransitionResult['logEvents'] = [];

  // =========================================================================
  // CASE 1: Client IS DETECTED on target AP & SSID
  // =========================================================================
  if (isPresentOnTarget && observedClient) {
    const apMac = observedClient.apMac || currentState.currentApMac;
    let newStatus: AttendanceRegistrationStatus = 'PRESENT';
    let shouldOpenInterval: StateTransitionResult['shouldOpenInterval'];
    let shouldCloseInterval: StateTransitionResult['shouldCloseInterval'];
    if (currentState.status !== 'PRESENT') shouldCloseInterval = { leftAt: now };

    // Roaming check: AP changed among target APs
    if (currentState.currentApMac && currentState.currentApMac.toLowerCase() !== apMac?.toLowerCase()) {
      logEvents.push({
        type: 'ROAM_AP',
        message: `${currentState.displayName} chuyển AP từ ${currentState.currentApMac} sang ${apMac}`,
        details: { oldAp: currentState.currentApMac, newAp: apMac },
      });
    }

    // Returning to presence from absence / unknown
    if (currentState.status === 'TEMPORARY_ABSENT' || currentState.status === 'ALERT_ABSENT' || currentState.status === 'UNKNOWN') {
      const wasAlert = currentState.status === 'ALERT_ABSENT';
      logEvents.push({
        type: wasAlert ? 'RECOVERED' : 'RECONNECT',
        message: wasAlert
          ? `${currentState.displayName} đã quay lại phòng họp sau thời gian vắng mặt cảnh báo.`
          : `${currentState.displayName} đã kết nối lại phòng họp.`,
        details: { apMac, previousStatus: currentState.status },
      });

      // Open new presence interval
      shouldOpenInterval = {
        apMac,
        status: 'PRESENT',
        joinedAt: now,
      };
    } else if (!currentState.lastSeenAt) {
      // Very first connect
      shouldOpenInterval = {
        apMac,
        status: 'PRESENT',
        joinedAt: now,
      };
      logEvents.push({
        type: 'CONNECT',
        message: `${currentState.displayName} đã kết nối vào phòng họp (AP: ${apMac}).`,
        details: { apMac },
      });
    }

    const isNewlyReconnected =
      currentState.status === 'TEMPORARY_ABSENT' ||
      currentState.status === 'ALERT_ABSENT' ||
      currentState.status === 'UNKNOWN';

    return {
      registrationId: currentState.id,
      newStatus,
      currentApMac: apMac,
      lastSeenAt: now,
      absentStartedAt: null, // Reset absent timer
      consecutiveMissCount: 0, // Reset miss counter
      deltaPresentSeconds: 10,
      deltaAbsentSeconds: 0,
      deltaUnknownSeconds: 0,
      newWarningCount: currentState.warningCount, // Keep historical warnings count!
      shouldOpenInterval,
      shouldCloseInterval,
      isNewlyReconnected,
      logEvents,
    };
  }

  // =========================================================================
  // CASE 2: Client IS NOT DETECTED on target AP
  // =========================================================================
  const nextMissCount = currentState.consecutiveMissCount + 1;
  const mergedBreaks: Array<[number, number]> = [];
  if (breaks?.length) {
    const raw = breaks
      .map(b => [new Date(b.startedAt).getTime(), new Date(b.endedAt).getTime()] as [number, number])
      .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s)
      .sort((a, b) => a[0] - b[0]);
    for (const [s, e] of raw) {
      const last = mergedBreaks[mergedBreaks.length - 1];
      if (last && s <= last[1]) last[1] = Math.max(last[1], e);
      else mergedBreaks.push([s, e]);
    }
  }

  let absentStarted = currentState.status === 'UNKNOWN' ? now : currentState.absentStartedAt || now;
  if (currentState.status === 'PRESENT' && !currentState.absentStartedAt && currentState.lastSeenAt) {
    const lastSeenMs = new Date(currentState.lastSeenAt).getTime();
    if (!currentState.currentApMac && currentState.createdAt && new Date(currentState.createdAt).getTime() < lastSeenMs) {
      // Early pre-start check-in that never appeared on the AP when the meeting started
      absentStarted = new Date(lastSeenMs);
    } else if (mergedBreaks.length) {
      // Attendee disconnected during a break and remained offline after the break ended
      const endedBreak = mergedBreaks.find(([, be]) => lastSeenMs <= be && be <= now.getTime());
      if (endedBreak) absentStarted = new Date(endedBreak[1]);
    }
  }

  let newStatus: AttendanceRegistrationStatus = currentState.status;
  let newWarningCount = currentState.warningCount;
  let shouldCloseInterval: StateTransitionResult['shouldCloseInterval'];
  let isNewlyDisconnected = false;

  // A fresh, successful Controller snapshot is authoritative. Only enrollment gets
  // a short grace while guest authorization propagates; established clients leave immediately.
  const enrollmentRef = currentState.createdAt || currentState.lastSeenAt;
  const enrollmentGrace = !currentState.currentApMac && currentState.status === 'PRESENT' &&
    !!enrollmentRef && now.getTime() - new Date(enrollmentRef).getTime() < 6000 && !observedClient;
  if (enrollmentGrace) return { registrationId:currentState.id,newStatus:'PRESENT',currentApMac:currentState.currentApMac,lastSeenAt:currentState.lastSeenAt,absentStartedAt:null,consecutiveMissCount:nextMissCount,deltaPresentSeconds:0,deltaAbsentSeconds:0,deltaUnknownSeconds:0,newWarningCount:currentState.warningCount,logEvents:[] };
  if (currentState.status === 'PRESENT' || currentState.status === 'UNKNOWN') {
    newStatus = 'TEMPORARY_ABSENT';
    shouldCloseInterval = { leftAt: absentStarted };
    isNewlyDisconnected = true;
    logEvents.push({type:'DISCONNECT',message:`${currentState.displayName} đã mất kết nối WiFi trong phạm vi buổi họp.`,details:{absentStartedAt:absentStarted.toISOString(),primaryMac:currentState.primaryMac}});
  }

  // Calculate elapsed absent time from when disconnection started (excluding break overlap)
  let breakMs = 0;
  for (const [bs, be] of mergedBreaks) {
    const oStart = Math.max(absentStarted.getTime(), bs);
    const oEnd = Math.min(now.getTime(), be);
    if (oEnd > oStart) breakMs += oEnd - oStart;
  }
  const absentElapsedSeconds = Math.max(0, Math.floor((now.getTime() - absentStarted.getTime() - breakMs) / 1000));
  const warningThresholdSeconds = warningThresholdMinutes * 60;

  // Check if absent continuously exceeded warning threshold (e.g. 15 minutes) -> Mark ALERT_ABSENT
  if (absentElapsedSeconds >= warningThresholdSeconds && currentState.status !== 'ALERT_ABSENT' && newStatus === 'TEMPORARY_ABSENT') {
    newStatus = 'ALERT_ABSENT';
    newWarningCount = currentState.warningCount + 1;

    logEvents.push({
      type: 'ALERT_TRIGGERED',
      message: `CẢNH BÁO ĐỎ: ${currentState.displayName} đã mất kết nối liên tục ${Math.round(absentElapsedSeconds / 60)} phút (ngưỡng: ${warningThresholdMinutes} phút). Trạng thái chuyển sang VẮNG MẶT.`,
      details: {
        absentElapsedMinutes: Math.round(absentElapsedSeconds / 60),
        warningThresholdMinutes,
      },
    });
  }

  return {
    registrationId: currentState.id,
    newStatus,
    currentApMac: currentState.currentApMac,
    lastSeenAt: currentState.lastSeenAt,
    absentStartedAt: absentStarted,
    consecutiveMissCount: nextMissCount,
    deltaPresentSeconds: 0,
    deltaAbsentSeconds: 10,
    deltaUnknownSeconds: 0,
    newWarningCount,
    shouldCloseInterval,
    isNewlyDisconnected,
    shouldOpenInterval: isNewlyDisconnected ? {status:'ABSENT',joinedAt:absentStarted,apMac:currentState.currentApMac} : undefined,
    logEvents,
  };
}
