import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { formatVietnamTime } from '@/lib/vietnam-time';
import { detectDeviceVendor } from '@/lib/attendance/constants';
import { broadcastSessionUpdate } from '@/lib/attendance/monitor';
import { FormFieldDefinition } from '@/types/attendance';
import { cleanMac, PortalContextError, resolveAttendanceSession, resolvePortalAccess } from '@/lib/attendance/runtime';
import { assertPortalRequestSource, resolveSealedRequestSource } from '@/lib/network/portal-source';
import { gatewayForIp, resolveHotspotHost } from '@/lib/network/hotspot-gateway';
import { inspectUnifiPortal } from '@/lib/network/campaign-hotspot';
import { CampaignHotspotError } from '@/lib/network/campaign-hotspot-policy';
import { AttendanceSubmissionError as SubmissionError, readAttendanceBody, signedAttendanceContext, validateAttendanceAnswers } from '@/lib/attendance/portal-submission';
import { lockAttendanceSession } from '@/lib/attendance/locking';
import { attendanceIdentityKey } from '@/lib/attendance/identity-key';
import {
  attendanceDepartmentValue,
  DUPLICATE_ATTENDEE_PHONE_FIELD,
  DUPLICATE_ATTENDEE_PHONE_FIELD_ID,
  findPhoneField,
  findSameNameDepartmentRegistrations,
  isValidAttendancePhone,
  normalizeAttendanceIdentity,
  readAttendancePhone,
  sameAttendanceNameAndDepartment,
} from '@/lib/attendance/identity';
import { withSourceRateLimit } from '@/lib/request-rate-limit';

export const dynamic = 'force-dynamic';
type RegistrationWithIntervals = Prisma.AttendanceRegistrationGetPayload<{ include: { intervals: true } }>;
const submissionResponse = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
async function handlePOST(req: NextRequest) {
  try {
    const body = await readAttendanceBody(req);
    const context = signedAttendanceContext(body);
    const normMac = context.mac;
    // MikroTik Hotspot networks: the router's host table for the sealed source IP
    // must name this MAC on the signed hotspot server (the room VLAN is the location proof).
    const gatewayIp = context.gateway ? resolveSealedRequestSource(req) : null;
    const gateway = context.gateway ? gatewayForIp(gatewayIp) : null;
    if (context.gateway && (!gateway || gateway.server !== context.gateway || await resolveHotspotHost(gatewayIp!, gateway) !== normMac)) throw new SubmissionError(403, 'Không xác minh được kết nối WiFi. Vui lòng mở lại trang đăng nhập.');
    const ip = context.gateway ? gatewayIp : await assertPortalRequestSource(req, normMac);
    const { trial, linkLogin } = body;
    let answers: Record<string, string | boolean | string[]> = {};
    // Resolve an ID to lock, then recheck network/time/status after that lock is held.
    const candidate = await resolveAttendanceSession(prisma, context);
    if (!candidate) throw new SubmissionError(404, 'Hiện không có buổi điểm danh nào đang diễn ra.');
    // A saved popup cannot prove the visitor is still on the same room AP.
    if (context.unifiSite) await inspectUnifiPortal(context);
    const result = await prisma.$transaction(async tx => {
      await lockAttendanceSession(tx, candidate.id);
      const now = new Date();
      const session = await resolveAttendanceSession(tx, context, now);
      if (!session || session.id !== candidate.id) throw new SubmissionError(404, 'Buổi điểm danh đã kết thúc hoặc không còn phù hợp với mạng WiFi.');
      const runtime = await resolvePortalAccess(tx, context, body.portalSessionId);
      if (!runtime || runtime.attendanceSession?.id !== session.id) throw new SubmissionError(400, 'Invalid or expired portal session');
      const fields = Array.isArray(session.formSchema) ? session.formSchema as unknown as FormFieldDefinition[] : [];
      const suppliedAnswers = body.answers && typeof body.answers === 'object' && !Array.isArray(body.answers) ? body.answers as Record<string, unknown> : {};
      const includesDuplicatePhone = Object.prototype.hasOwnProperty.call(suppliedAnswers, DUPLICATE_ATTENDEE_PHONE_FIELD_ID);
      const validationFields = includesDuplicatePhone && !findPhoneField(fields) ? [...fields, DUPLICATE_ATTENDEE_PHONE_FIELD] : fields;
      answers = validateAttendanceAnswers(suppliedAnswers, validationFields, session.nameFieldKey || 'fullname', session.idFieldKey || 'employee_code');
      const displayName = String(answers[session.nameFieldKey || 'fullname'] || answers.fullname || 'Người tham dự').trim();
      const identityValue = String(answers[session.idFieldKey || 'employee_code'] || answers.employee_code || normMac).trim();
      if (!identityValue) throw new SubmissionError(400, 'Mã định danh người tham dự không được để trống.');
      const registrations = await tx.attendanceRegistration.findMany({
        where: { sessionId: session.id },
        select: { id: true, identityKey: true, identityValue: true, displayName: true, formAnswers: true, primaryMac: true },
      });
      const sameMac = (value: string) => cleanMac(value) === normMac;
      const deviceRegistration = registrations.find(registration => sameMac(registration.primaryMac));
      const department = attendanceDepartmentValue(fields, answers);
      const nameAndDepartmentMatch = (registration: typeof registrations[number]) => sameAttendanceNameAndDepartment({
        fields,
        nameFieldKey: session.nameFieldKey || 'fullname',
        displayName,
        answers,
        registration,
      });
      if (deviceRegistration && (
        normalizeAttendanceIdentity(deviceRegistration.identityValue) !== normalizeAttendanceIdentity(identityValue) ||
        !nameAndDepartmentMatch(deviceRegistration)
      )) throw new SubmissionError(409, 'Thiết bị này đã điểm danh bằng thông tin khác. Vui lòng liên hệ Ban Tổ chức / Chủ trì cuộc họp để được điều chỉnh.', { isDeviceConflict: true, code: 'ATTENDANCE_DEVICE_CONFLICT' });

      // Real employee IDs remain unique; name-based forms can register same-name
      // people from different departments, and phone disambiguates exact matches.
      // Checked before name/phone disambiguation so a reused ID cannot probe which
      // attendees or phone numbers exist (F-6f73810ba3).
      const identityIsName = normalizeAttendanceIdentity(identityValue) === normalizeAttendanceIdentity(displayName);
      if (!identityIsName && registrations.some(registration => !sameMac(registration.primaryMac) && normalizeAttendanceIdentity(registration.identityValue) === normalizeAttendanceIdentity(identityValue))) {
        throw new SubmissionError(409, `Mã định danh "${identityValue}" đã được đăng ký trên một thiết bị khác.`, { isDeviceConflict: true, code: 'ATTENDANCE_DEVICE_CONFLICT' });
      }
      const duplicateAttendees = findSameNameDepartmentRegistrations({
        fields,
        nameFieldKey: session.nameFieldKey || 'fullname',
        displayName,
        answers,
        registrations,
        mac: normMac,
      });
      const phone = readAttendancePhone(validationFields, answers);
      const phoneField = findPhoneField(fields);
      if (phone && !isValidAttendancePhone(phone.value)) {
        const fieldId = phoneField?.id || DUPLICATE_ATTENDEE_PHONE_FIELD_ID;
        throw new SubmissionError(422, 'Vui lòng nhập số điện thoại hợp lệ.', { fieldErrors: { [fieldId]: 'Số điện thoại phải có từ 8 đến 15 chữ số.' } });
      }
      if (duplicateAttendees.length && !phone) {
        throw new SubmissionError(409, 'Đã có người cùng họ tên và đơn vị công tác. Vui lòng nhập số điện thoại để phân biệt.', {
          code: 'DUPLICATE_ATTENDEE_PHONE_REQUIRED',
          requiredField: phoneField?.id || DUPLICATE_ATTENDEE_PHONE_FIELD_ID,
        });
      }
      if (duplicateAttendees.length && phone) {
        const phoneMatchesExisting = duplicateAttendees.some(registration => {
          const previousPhone = readAttendancePhone(fields, registration.formAnswers as Record<string, unknown> || {});
          return previousPhone?.normalized === phone.normalized;
        });
        if (phoneMatchesExisting) throw new SubmissionError(409, 'Số điện thoại này đã được dùng để điểm danh trên một thiết bị khác. Vui lòng liên hệ Ban Tổ chức nếu bạn đổi thiết bị.', { isDeviceConflict: true, code: 'ATTENDANCE_DEVICE_CONFLICT' });
      }

      const identityKey = attendanceIdentityKey({ displayName, department, identityValue, phone: phone?.normalized });
      const identityRegistration = registrations.find(registration => registration.identityKey === identityKey);
      const existingSummary = deviceRegistration || identityRegistration;
      if (existingSummary && !sameMac(existingSummary.primaryMac)) throw new SubmissionError(409, `Mã định danh "${identityValue}" đã được đăng ký trên một thiết bị khác. Nếu bạn đổi thiết bị, vui lòng liên hệ Ban Tổ chức / Chủ trì cuộc họp để được xác nhận đổi thiết bị chính.`, { isDeviceConflict: true, code: 'ATTENDANCE_DEVICE_CONFLICT' });
      const existing: RegistrationWithIntervals | null = existingSummary
        ? await tx.attendanceRegistration.findUnique({ where: { id: existingSummary.id }, include: { intervals: true } })
        : null;
      if (existingSummary && !existing) throw new SubmissionError(409, 'Thông tin điểm danh vừa thay đổi. Vui lòng gửi lại biểu mẫu.');
      const deviceVendor = detectDeviceVendor(normMac);
      const sessionStart = session.startTime ? new Date(session.startTime) : now;
      const effectiveJoinTime = Number.isFinite(sessionStart.getTime())
        ? new Date(Math.max(now.getTime(), sessionStart.getTime()))
        : now;
      const isPreStart = Number.isFinite(sessionStart.getTime()) && now < sessionStart;
      const previousStatus = existing?.status;
      const existingIntervals = Array.isArray((existing as any)?.intervals) ? [...(existing as any).intervals] : [];
      const clampedExistingFirstSeen = existing?.firstSeenAt
        ? Number.isFinite(sessionStart.getTime())
          ? new Date(Math.max(new Date(existing.firstSeenAt).getTime(), sessionStart.getTime()))
          : new Date(existing.firstSeenAt)
        : effectiveJoinTime;
      const registration = existing
        ? await tx.attendanceRegistration.update({
            where: { id: existing.id },
            data: {
              identityKey,
              displayName,
              formAnswers: answers,
              primaryIp: ip || existing.primaryIp,
              firstSeenAt: clampedExistingFirstSeen,
              lastSeenAt: effectiveJoinTime,
              absentStartedAt: null,
              status: 'PRESENT',
              consecutiveMissCount: 0,
            },
          })
        : await tx.attendanceRegistration.create({
            data: {
              sessionId: session.id,
              identityKey,
              identityValue,
              displayName,
              formAnswers: answers,
              primaryMac: normMac,
              primaryIp: ip || null,
              deviceVendor,
              firstSeenAt: effectiveJoinTime,
              lastSeenAt: effectiveJoinTime,
              status: 'PRESENT',
              consecutiveMissCount: 0,
            },
          });
      if (!existing) {
        await tx.attendanceInterval.create({ data: { registrationId: registration.id, joinedAt: effectiveJoinTime, apMac: cleanMac(context.apMac) || null, status: 'PRESENT' } });
        await tx.attendanceUnregisteredClient.deleteMany({ where: { sessionId: session.id, mac: normMac } });
        await tx.attendanceLog.create({ data: { sessionId: session.id, registrationId: registration.id, type: 'REGISTER', message: isPreStart ? `${displayName} (${identityValue}) đã điểm danh sớm từ thiết bị ${normMac}; hệ thống sẽ bắt đầu tính giờ lúc ${formatVietnamTime(sessionStart)}.` : `${displayName} (${identityValue}) đã hoàn tất biểu mẫu điểm danh từ thiết bị ${normMac}.`, details: { ip: ip || null, deviceVendor, isPreStart, officialStartTime: effectiveJoinTime.toISOString() }, createdAt: now } });
      } else if (previousStatus !== 'PRESENT') {
        const openIntervals =
          (await (tx.attendanceInterval as any).findMany?.({ where: { registrationId: registration.id, leftAt: null } })) ||
          existingIntervals.filter((i: any) => !i.leftAt);
        const hasOpenPresent = openIntervals.some((i: any) => i.status === 'PRESENT');
        for (const open of openIntervals) {
          if (open.status === 'PRESENT') continue;
          const closedLeft = new Date(Math.max(new Date(open.joinedAt).getTime(), effectiveJoinTime.getTime()));
          await tx.attendanceInterval.update({
            where: { id: open.id },
            data: { leftAt: closedLeft, durationSeconds: Math.max(0, Math.floor((closedLeft.getTime() - new Date(open.joinedAt).getTime()) / 1000)) },
          });
        }
        if (!hasOpenPresent) {
          await tx.attendanceInterval.create({ data: { registrationId: registration.id, joinedAt: effectiveJoinTime, apMac: cleanMac(context.apMac) || null, status: 'PRESENT' } });
        }
      }
      return { session, registration, displayName, identityValue, now, isPreStart, sessionStart, portalSessionId: runtime.portalSessionId };
    }, { isolationLevel: 'ReadCommitted' });
    try {
      await prisma.wifiUser.upsert({ where: { mac: normMac }, update: { ip: ip || undefined, phone: answers.phone ? String(answers.phone) : undefined }, create: { mac: normMac, ip: ip || null, phone: answers.phone ? String(answers.phone) : null } });
    } catch { /* The attendance transaction is authoritative if the general user profile fails. */ }
    await broadcastSessionUpdate(result.session.id, { type: 'ATTENDEE_REGISTERED', registrationId: result.registration.id, displayName: result.displayName, identityValue: result.identityValue, timestamp: result.now.toISOString() });
    const params = new URLSearchParams({ mac: normMac, ip: ip || '', ssid: result.session.ssid, portalSessionId: result.portalSessionId });
    const isUrl = (value: unknown): value is string => typeof value === 'string' && /^https?:\/\//i.test(value);
    if (isUrl(trial)) params.set('trial', trial);
    if (isUrl(linkLogin)) params.set('link-login', linkLogin);
    if (isUrl(body.linkLoginOnly)) params.set('link-login-only', body.linkLoginOnly);
    if (result.session.campaignId) params.set('campaignId', result.session.campaignId);
    if (context.apMac) params.set('apMac', context.apMac);
    const publicRegistration = { ...result.registration } as Record<string, unknown>;
    delete publicRegistration.identityKey;
    return submissionResponse({
      success: true,
      data: {
        registration: publicRegistration,
        isPreStart: result.isPreStart,
        scheduledStartTime: Number.isFinite(result.sessionStart.getTime()) ? result.sessionStart.toISOString() : undefined,
        message: result.session.successMessage || 'Điểm danh thành công! Đang kết nối Internet...',
        redirectConnectUrl: `/api/connect?${params}`,
      },
    });
  } catch (error) {
    if (error instanceof SubmissionError) return submissionResponse({ success: false, error: error.message, ...error.extra }, error.status);
    if (error instanceof CampaignHotspotError) return submissionResponse({ success: false, error: error.message }, error.status);
    if (error instanceof PortalContextError) return submissionResponse({ success: false, error: error.message }, 400);
    // Prisma errors can embed request parameters and attendee answers.
    console.error('[api/attendance/portal/submit POST] Unexpected persistence failure');
    return submissionResponse({ success: false, error: 'Internal server error' }, 500);
  }
}
export const POST = withSourceRateLimit('portalWrite', handlePOST);
