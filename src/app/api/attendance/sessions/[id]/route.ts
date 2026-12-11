import { formatVietnamDateTime } from '@/lib/vietnam-time';
import {readMeetingWifiStatus} from '@/lib/attendance/meeting-wifi-status-reader';
import {readMeetingSettings,writeMeetingSettings,meetingSettingsInput,enforceManagedMeetingScope,rememberFallbackMeetingSettings,type MeetingSettings} from '@/lib/attendance/meeting-settings';
import { withPermission } from '@/lib/api-access';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { lockAttendanceSchedules, lockAttendanceSession } from '@/lib/attendance/locking';
import { attendanceSessionView } from '@/lib/attendance/session-view';
import { broadcastSessionUpdate } from '@/lib/attendance/monitor';
import { attendanceDurations, effectiveDurationSeconds } from '@/lib/attendance/observations';
import { authenticateRequest } from '@/lib/auth';
import { AttendanceInputError, validateSessionInput, validateSessionRelations } from '@/lib/attendance/session-validation';

export const dynamic = 'force-dynamic';

async function handleGET(
  req: NextRequest,
  { params: routeParams }: { params: Promise<{ id: string }> }
) {
  const params = await routeParams;
  if (!authenticateRequest(req)) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const { id } = params;

    const data = await attendanceSessionView(id);
    if (!data) return NextResponse.json({success:false,error:'Không tìm thấy buổi điểm danh.'},{status:404});

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[api/attendance/sessions/[id] GET] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}

async function handlePATCH(req: NextRequest, { params: routeParams }: { params: Promise<{ id: string }> }) {
  const params = await routeParams;
  if (!authenticateRequest(req)) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const body = await req.json();
    if(!body||typeof body!=='object'||Array.isArray(body))throw new AttendanceInputError('Dữ liệu buổi họp không hợp lệ.');
    const updated = await prisma.$transaction(async tx => {
      await lockAttendanceSession(tx, params.id);
      const current = await tx.attendanceSession.findUnique({ where: { id: params.id }, include: { registrations: { include: { intervals: true } } } });
      if (!current) throw new AttendanceInputError('Không tìm thấy buổi điểm danh.', 404);
      if(body.attendanceEnabled!==undefined&&typeof body.attendanceEnabled!=='boolean')throw new AttendanceInputError('Công tắc điểm danh không hợp lệ.');
      const now = new Date();
      if(current.status==='ENDED' && (body.breakDurationMinutes!==undefined || body.endBreakNow!==undefined || body.breaks!==undefined)){
        throw new AttendanceInputError('Buổi họp đã kết thúc, không thể thay đổi giờ giải lao.',409);
      }
      const previousSettings=await readMeetingSettings(tx,current.id);
      let settings: MeetingSettings;
      try {
        settings=meetingSettingsInput(body,previousSettings,now);
      } catch (error) {
        throw new AttendanceInputError(error instanceof Error?error.message:'Cấu hình buổi họp không hợp lệ.',400);
      }
      const rawEndCandidate = body.endTime !== undefined && body.endTime !== null && body.endTime !== '' ? body.endTime : body.endedAt;
      if (body.status === 'ENDED' && current.status !== 'ENDED' && rawEndCandidate !== undefined && rawEndCandidate !== null && rawEndCandidate !== '') {
        const parsedEnd = new Date(rawEndCandidate as string);
        const effectiveStart = new Date((body.startTime ?? current.startTime) as string | Date);
        if (
          !Number.isNaN(parsedEnd.getTime()) &&
          !Number.isNaN(effectiveStart.getTime()) &&
          parsedEnd <= effectiveStart &&
          Math.floor(parsedEnd.getTime() / 60000) === Math.floor(effectiveStart.getTime() / 60000)
        ) {
          const adjustedEndIso = new Date(Math.max(now.getTime(), effectiveStart.getTime() + 1000)).toISOString();
          if (body.endTime !== undefined) body.endTime = adjustedEndIso;
          if (body.endedAt !== undefined) body.endedAt = adjustedEndIso;
        }
      }
      const data = validateSessionInput(body, current);
      if(current.status!=='ENDED')try{enforceManagedMeetingScope(data,settings);}catch(error){throw new AttendanceInputError(error instanceof Error?error.message:'Phạm vi mạng không hợp lệ.');}
      // An ended meeting may only move its end EARLIER: nothing was recorded after the
      // original close, so the report is re-trimmed exactly like "Kết thúc" does.
      let reclosing=false;
      if(current.status==='ENDED'){
        const baseline=validateSessionInput({},current);
        if(data.endTime.getTime()!==baseline.endTime.getTime()){
          const sealedEnd=current.endedAt??current.endTime;
          if(data.endTime>=sealedEnd)throw new AttendanceInputError(`Chỉ sửa được giờ kết thúc sớm hơn giờ đã chốt (${formatVietnamDateTime(sealedEnd)}), vì sau thời điểm đó hệ thống không còn ghi nhận dữ liệu.`,409);
          reclosing=true;
        }
        for(const key of ['ssid','unifiSite','targetApMacs','templateId','campaignId','startTime','warningThresholdMinutes','formSchema','nameFieldKey','idFieldKey'] as const){
          if(JSON.stringify(data[key])!==JSON.stringify(baseline[key]))throw new AttendanceInputError('Buổi họp đã chốt: chỉ sửa thông tin mô tả, giữ nguyên mạng, lịch và cấu hình điểm danh.',409);
        }
      }
      await lockAttendanceSchedules(tx, [current, data]);
      await validateSessionRelations(tx, data, {...current,attendanceEnabled:previousSettings.attendanceEnabled}, settings.attendanceEnabled, settings.manageRoomWifi);
      const ending=data.status==='ENDED'&&current.status!=='ENDED';
      const pausing=previousSettings.attendanceEnabled&&!settings.attendanceEnabled&&current.status==='ACTIVE';
      const hasExplicitEndTime = reclosing || ending && (
        (body.endTime !== undefined && body.endTime !== null && body.endTime !== '') ||
        (body.endedAt !== undefined && body.endedAt !== null && body.endedAt !== '')
      );
      let closingTime: Date;
      if (hasExplicitEndTime) {
        const rawEnd = (body.endTime !== undefined && body.endTime !== null && body.endTime !== '') ? body.endTime : body.endedAt;
        closingTime = new Date(rawEnd as string);
        if (Number.isNaN(closingTime.getTime())) {
          throw new AttendanceInputError('Thời gian kết thúc không hợp lệ.', 400);
        }
        if (closingTime <= data.startTime) {
          throw new AttendanceInputError('Thời gian kết thúc phải lớn hơn thời gian bắt đầu.', 400);
        }
        // Ending fixes the data up to this instant; a future time (e.g. 11:30 picked as
        // 11:30 PM) would extend absence accounting into hours that have not happened.
        if (closingTime.getTime() > now.getTime() + 5 * 60000) {
          throw new AttendanceInputError(`Thời gian kết thúc không được sau thời điểm hiện tại (${formatVietnamDateTime(now)}, giờ Việt Nam).`, 400);
        }
        data.endTime = closingTime;
      } else {
        closingTime = new Date(Math.min(now.getTime(), current.endTime.getTime()));
        if (ending) {
          if (closingTime <= data.startTime) {
            closingTime = new Date(data.startTime.getTime() + 1000);
          }
          data.endTime = closingTime;
        }
      }

      if ((ending || reclosing) && settings.breaks?.length) {
        const clampedBreaks = settings.breaks
          .map(b => {
            const bStart = new Date(b.startedAt);
            const bEnd = new Date(b.endedAt);
            const cStart = new Date(Math.max(bStart.getTime(), data.startTime.getTime()));
            const cEnd = new Date(Math.min(bEnd.getTime(), closingTime.getTime()));
            if (cEnd <= cStart) return null;
            return {
              ...b,
              startedAt: cStart.toISOString(),
              endedAt: cEnd.toISOString(),
              durationMinutes: Math.max(1, Math.round((cEnd.getTime() - cStart.getTime()) / 60000)),
            };
          })
          .filter((b): b is NonNullable<typeof b> => b !== null);
        settings = clampedBreaks.length ? { ...settings, breaks: clampedBreaks } : { version: 1 as const, attendanceEnabled: settings.attendanceEnabled, manageRoomWifi: settings.manageRoomWifi };
      }

      if (ending || pausing || reclosing) {
        const sessionStart = data.startTime;
        const breaks = settings.breaks || [];
        for (const registration of current.registrations) {
          const sortedIntervals = [...registration.intervals].sort(
            (a, b) => new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime()
          );
          const validIntervals: typeof registration.intervals = [];
          let intervalsTrimmed = false;

          for (const interval of sortedIntervals) {
            const joinedAt = new Date(interval.joinedAt);
            const leftAt = interval.leftAt ? new Date(interval.leftAt) : null;
            if (joinedAt >= closingTime || (leftAt && leftAt <= sessionStart)) {
              intervalsTrimmed = true;
              await (tx.attendanceInterval as any).deleteMany?.({ where: { id: interval.id } });
              const idx = registration.intervals.indexOf(interval);
              if (idx !== -1) registration.intervals.splice(idx, 1);
              continue;
            }
            const effectiveJoin = new Date(Math.max(joinedAt.getTime(), sessionStart.getTime()));
            const wasAfterClosing = !leftAt || leftAt > closingTime;
            if (leftAt && leftAt > closingTime) {
              intervalsTrimmed = true;
            }
            const effectiveLeft = new Date(
              Math.max(
                effectiveJoin.getTime(),
                leftAt ? Math.min(leftAt.getTime(), closingTime.getTime()) : closingTime.getTime()
              )
            );
            const durationSeconds = effectiveDurationSeconds(effectiveJoin, effectiveLeft, breaks, sessionStart, effectiveLeft);
            if (wasAfterClosing || joinedAt < sessionStart || interval.durationSeconds !== durationSeconds) {
              const closed = await tx.attendanceInterval.update({
                where: { id: interval.id },
                data: {
                  ...(joinedAt < sessionStart ? { joinedAt: effectiveJoin } : {}),
                  leftAt: effectiveLeft,
                  durationSeconds,
                },
              });
              const idx = registration.intervals.indexOf(interval);
              if (idx !== -1) registration.intervals[idx] = closed;
              validIntervals.push(closed);
            } else {
              validIntervals.push(interval);
            }
          }

          const rawFirstSeen = registration.firstSeenAt ? new Date(registration.firstSeenAt) : null;
          const clampedFirstSeen =
            rawFirstSeen && rawFirstSeen <= closingTime
              ? new Date(Math.max(rawFirstSeen.getTime(), sessionStart.getTime()))
              : null;
          const durations = attendanceDurations(validIntervals, clampedFirstSeen, closingTime, breaks, sessionStart);

          const regPatch: Record<string, unknown> = { ...durations };
          if (rawFirstSeen) {
            if (!clampedFirstSeen) {
              regPatch.firstSeenAt = null;
            } else if (clampedFirstSeen.getTime() !== rawFirstSeen.getTime()) {
              regPatch.firstSeenAt = clampedFirstSeen;
            }
          }
          const rawLastSeen = registration.lastSeenAt ? new Date(registration.lastSeenAt) : null;
          if (rawLastSeen && rawLastSeen < sessionStart && clampedFirstSeen) {
            regPatch.lastSeenAt = sessionStart;
          }
          if (hasExplicitEndTime || intervalsTrimmed) {
            const lastInterval = validIntervals[validIntervals.length - 1];
            const lastPresentInterval = [...validIntervals].reverse().find(i => i.status === 'PRESENT');
            if (rawLastSeen && rawLastSeen > closingTime) {
              if (!lastInterval) {
                regPatch.lastSeenAt = clampedFirstSeen;
              } else if (lastInterval.status === 'PRESENT') {
                regPatch.lastSeenAt = closingTime;
              } else {
                regPatch.lastSeenAt = lastPresentInterval?.leftAt ? new Date(lastPresentInterval.leftAt) : clampedFirstSeen;
              }
            }
            if (lastInterval) {
              if (lastInterval.status === 'PRESENT') {
                regPatch.status = 'PRESENT';
                regPatch.absentStartedAt = null;
              } else if (lastInterval.status === 'UNKNOWN') {
                regPatch.status = 'UNKNOWN';
                regPatch.absentStartedAt = null;
              } else {
                const absentSecs = effectiveDurationSeconds(lastInterval.joinedAt, closingTime, breaks, sessionStart, closingTime);
                regPatch.status = absentSecs >= data.warningThresholdMinutes * 60 ? 'ALERT_ABSENT' : 'TEMPORARY_ABSENT';
                regPatch.absentStartedAt = lastInterval.joinedAt;
              }
              const recomputedWarnings = validIntervals.filter(
                i =>
                  i.status === 'ABSENT' &&
                  effectiveDurationSeconds(i.joinedAt, i.leftAt || closingTime, breaks, sessionStart, closingTime) >=
                    data.warningThresholdMinutes * 60
              ).length;
              regPatch.warningCount = recomputedWarnings;
            } else {
              regPatch.status = 'TEMPORARY_ABSENT';
              regPatch.absentStartedAt = null;
              regPatch.warningCount = 0;
            }
          }

          await tx.attendanceRegistration.update({ where: { id: registration.id }, data: regPatch });
        }
        if ((ending || reclosing) && hasExplicitEndTime) {
          await (tx.attendanceLog as any).deleteMany?.({
            where: {
              sessionId: current.id,
              createdAt: { gt: closingTime },
              type: { in: ['DISCONNECT', 'CONNECT', 'RECONNECT', 'ALERT_TRIGGERED', 'RECOVERED'] },
            },
          });
        }
        await tx.attendanceLog.create({
          data: {
            sessionId: current.id,
            type: ending ? 'SESSION_END' : 'SYSTEM_SYNC',
            message: reclosing
              ? `Quản trị viên sửa giờ kết thúc buổi họp thành ${formatVietnamDateTime(closingTime)} và tính lại số liệu.`
              : ending
              ? hasExplicitEndTime
                ? `Buổi họp đã kết thúc và xác minh chốt dữ liệu đến ${formatVietnamDateTime(closingTime)}.`
                : 'Buổi họp đã kết thúc và chốt dữ liệu báo cáo.'
              : 'Đã tắt điểm danh và chốt các khoảng hiện diện đang mở.',
            details: ending || reclosing ? { endedAt: closingTime.toISOString(), retroactiveVerification: hasExplicitEndTime } : {},
            createdAt: now,
          },
        });
      } else {
        if (data.startTime.getTime() !== current.startTime.getTime()) {
          for (const registration of current.registrations) {
            const regCreatedAt = registration.createdAt ? new Date(registration.createdAt) : null;
            const rawFirstSeen = registration.firstSeenAt ? new Date(registration.firstSeenAt) : null;
            const wasPreStart =
              (rawFirstSeen && rawFirstSeen < data.startTime) ||
              (regCreatedAt && regCreatedAt < current.startTime && rawFirstSeen && rawFirstSeen.getTime() === current.startTime.getTime());
            if (wasPreStart) {
              const effectiveJoin = new Date(
                Math.max(regCreatedAt ? regCreatedAt.getTime() : data.startTime.getTime(), data.startTime.getTime())
              );
              for (const interval of registration.intervals) {
                const joinedAt = new Date(interval.joinedAt);
                if (!interval.leftAt && (joinedAt < data.startTime || joinedAt.getTime() === current.startTime.getTime())) {
                  await tx.attendanceInterval.update({
                    where: { id: interval.id },
                    data: { joinedAt: effectiveJoin },
                  });
                }
              }
              const rawLastSeen = registration.lastSeenAt ? new Date(registration.lastSeenAt) : null;
              await tx.attendanceRegistration.update({
                where: { id: registration.id },
                data: {
                  firstSeenAt: effectiveJoin,
                  ...(rawLastSeen && (rawLastSeen < data.startTime || rawLastSeen.getTime() === current.startTime.getTime())
                    ? { lastSeenAt: effectiveJoin }
                    : {}),
                },
              });
            }
          }
        }
        if (data.status === 'ACTIVE' && current.status !== 'ACTIVE') {
          await tx.attendanceLog.create({ data: { sessionId: current.id, type: 'SESSION_START', message: 'Buổi họp được kích hoạt chế độ giám sát trực tiếp.', createdAt: now } });
        } else if (body.breakDurationMinutes !== undefined || body.endBreakNow === true) {
          const breaks = settings.breaks || [];
          const cutoff = new Date(Math.min(now.getTime(), data.endTime.getTime()));
          for (const registration of current.registrations) {
            const rawFirstSeen = registration.firstSeenAt ? new Date(registration.firstSeenAt) : null;
            const clampedFirstSeen = rawFirstSeen
              ? new Date(Math.max(rawFirstSeen.getTime(), data.startTime.getTime()))
              : null;
            await tx.attendanceRegistration.update({
              where: { id: registration.id },
              data: attendanceDurations(registration.intervals, clampedFirstSeen, cutoff, breaks, data.startTime),
            });
          }
          const latestBreak = breaks[breaks.length - 1];
          await tx.attendanceLog.create({
            data: {
              sessionId: current.id,
              type: 'SYSTEM_SYNC',
              message: body.endBreakNow
                ? 'Quản trị viên đã kết thúc sớm giờ giải lao và tiếp tục tính điểm danh.'
                : `Quản trị viên đã thiết lập giờ giải lao ${latestBreak?.durationMinutes || body.breakDurationMinutes} phút (không tính vào thời gian điểm danh).`,
              details: latestBreak ? { break: { ...latestBreak } } : {},
              createdAt: now,
            },
          });
        }
      }
      rememberFallbackMeetingSettings(current.id, settings);
      if(tx.systemSetting)await writeMeetingSettings(tx,current.id,settings);
      return tx.attendanceSession.update({ where: { id: current.id }, data: { ...data, ...(ending || reclosing ? { endedAt: closingTime } : {}) } });
    }, { isolationLevel: 'ReadCommitted',timeout:30000 });
    await broadcastSessionUpdate(params.id,{type:'SESSION_UPDATED'});
    const settings=await readMeetingSettings(prisma,params.id);
    return NextResponse.json({ success: true, data: {...updated,...settings,wifiStatus:await readMeetingWifiStatus({...updated,...settings})} });
  } catch (error) {
    if (error instanceof AttendanceInputError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    console.error('[api/attendance/sessions/[id] PATCH] Error:', error);
    return NextResponse.json({ success: false, error: 'Không thể lưu buổi điểm danh. Vui lòng thử lại.' }, { status: 500 });
  }
}

async function handleDELETE(
  req: NextRequest,
  { params: routeParams }: { params: Promise<{ id: string }> }
) {
  const params = await routeParams;
  if (!authenticateRequest(req)) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  try {
    const { id } = params;
    await prisma.$transaction(async tx => {
      await lockAttendanceSession(tx,id);
      const session=await tx.attendanceSession.findUnique({where:{id}});
      if(!session)throw new AttendanceInputError('Không tìm thấy buổi điểm danh.',404);
      if(['READY','ACTIVE'].includes(session.status))throw new AttendanceInputError('Hãy kết thúc buổi họp trước khi xóa.',409);
      if(session.status==='ENDED'){
        // Keep the ended row until the worker has restored APs and revoked every
        // native guest grant: cleanup uses this row as proof that access ended.
        const [wifiRecords,guestRecords]=await Promise.all([
          tx.systemSetting.findMany({where:{OR:[{key:{startsWith:'attendance:meeting-wifi:owned:'}},{key:{startsWith:'attendance:meeting-wifi:cleanup:'}}]},select:{key:true,value:true}}),
          tx.systemSetting.findMany({where:{key:{startsWith:'campaignHotspot:session:'},value:{path:['campaignId'],equals:`meeting_${id}`}},select:{key:true,value:true}}),
        ]);
        const wifiPending=wifiRecords.some(record=>{
          const value=record.value as Record<string,unknown>|null;
          return ['owners','consentOwners','meetingIds'].some(key=>Array.isArray(value?.[key]) && (value[key] as unknown[]).includes(id));
        });
        const guestPending=guestRecords.some(record=>{
          const value=record.value as Record<string,unknown>|null;
          return value?.campaignId===`meeting_${id}` && !['revoked','released'].includes(String(value.state));
        });
        if(wifiPending || guestPending)throw new AttendanceInputError('Đang khôi phục WiFi và thu hồi quyền truy cập của buổi họp. Hãy chờ hoàn tất trước khi xóa.',409);
      }
      await tx.attendanceSession.delete({where:{id}});
    });
    await broadcastSessionUpdate(id,{type:'SESSION_DELETED'});

    return NextResponse.json({ success: true });
  } catch (error) {
    if(error instanceof AttendanceInputError)return NextResponse.json({success:false,error:error.message},{status:error.status});
    console.error('[api/attendance/sessions/[id] DELETE] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Không thể xóa buổi điểm danh.' },
      { status: 500 }
    );
  }
}

export const GET = withPermission('read', handleGET);

export const PATCH = withPermission('operate', handlePATCH);

export const DELETE = withPermission('operate', handleDELETE);
