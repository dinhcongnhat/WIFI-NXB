# Meeting WiFi and Attendance Integrity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development or executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Ensure a meeting attendee can create or update a PRESENT record only with a valid signed Portal session for the same attendee, meeting, and WiFi identity, while accepting only the published form fields.

**Architecture:** Keep meeting selection and concurrency locking in the existing attendance runtime and transaction. Harden the submit route boundary: bound and validate the request, require and verify the signed Portal context, verify network source against DHCP when the configured source-binding guard is enabled, then validate answers against the active session schema before writing. Do not weaken or bypass the existing lock-and-recheck flow.

**Tech Stack:** Next.js App Router, TypeScript, Prisma, Vitest.

**Spec:** [2026-11-11-hotspot-meeting-room-security-report.md](../../audits/2026-11-11-hotspot-meeting-room-security-report.md), sections “Rủi ro và lỗ hổng theo mức độ” and “Flow WiFi phòng họp”.

## Global Constraints

- A missing, invalid, expired, or mismatched `portalSessionId` must never create or update attendance data.
- Bind the signed context to the normalized unicast MAC, SSID, AP MAC, UniFi site, and attendance session whenever each value is present in the signed token.
- Never treat request-body `ip`, `mac`, `ssid`, or `sessionId` as proof of network presence.
- Preserve the existing transaction, attendance-session lock, ambiguity checks, time checks, and duplicate-identity behavior.
- Do not change the meeting WiFi worker's AP scope, WLAN ownership snapshot, cleanup, or reset schedule as part of this API fix.
- Keep attendee form data out of logs and cap the decoded JSON body at 16 KiB.

## File Structure

- Modify `src/app/api/attendance/portal/submit/route.ts`: bounded parsing, strict signed-context requirement, network identity check, and schema-based answer validation.
- Reuse `src/lib/attendance/runtime.ts`: `readPortalSessionId` and `resolvePortalAccess`; avoid changing shared token behavior unless a caller audit proves it safe.
- Reuse `src/lib/network/portal-source.ts`: `assertPortalRequestSource` for sealed-source and DHCP lease binding when the deployment enables source binding.
- Modify `tests/attendance-routes.test.ts`: route-boundary attack and valid-flow cases using signed session fixtures.
- Modify `tests/attendance-concurrency.test.ts` and `tests/attendance-policies.test.ts` only where their submit fixtures need valid signed contexts.
- Review `tests/meeting-hotspot-runtime.test.ts`: preserve meeting scope and ambiguity policy.

### Task 1: Reject unsigned, mismatched, and unbound attendance submissions

**Interfaces:**

- Input: JSON submitted by the published attendance gate, including the existing signed `portalSessionId`.
- Trust source: `readPortalSessionId(portalSessionId)` and a sealed request source checked through `assertPortalRequestSource` when source binding is enabled.
- Output: existing success response only after context, active meeting, network identity, and attendance policy checks all pass.

- [ ] **Step 1: Add failing route tests for unsigned and forged identity submissions**

Cover all of these using the existing isolated route harness:

1. Missing token returns 400 or 403 and performs no attendance registration, interval, or log write.
2. A malformed or expired token is rejected with no writes.
3. A valid token paired with a different MAC, SSID, AP MAC, site, or attendance session is rejected with no writes.
4. A token for one meeting cannot be replayed against a second active meeting.
5. Invalid multicast, broadcast, all-zero, or malformed MAC values are rejected.
6. Existing valid signed submission succeeds, and a repeated valid submission follows the current idempotent update behavior.

Create signed fixtures with the exported `makePortalSessionId` helper and the current route test's meeting/template fixtures. Keep token values local to the test; do not use the production secret.

- [ ] **Step 2: Run the focused route test and confirm the attack cases fail**

Run: `npm test -- tests/attendance-routes.test.ts`

Expected: the missing-token and identity-mismatch cases expose the current permissive path before the fix.

- [ ] **Step 3: Make the signed Portal context mandatory at the route boundary**

Require a nonempty string `portalSessionId`; resolve it with `readPortalSessionId` and reject null. Normalize and validate MAC as a unicast address. Compare the signed claims to normalized request values, including `attendanceSessionId`, SSID, AP MAC, and UniFi site when supplied. Construct the trusted `NetworkContext` from signed claims; use request values only as consistency assertions, never as replacements for missing claims.

Call `resolvePortalAccess` with the validated signed context. Retain the current candidate-session lookup, lock, in-transaction re-resolution, ambiguity check, and exact-session comparison. Confirm `runtime.attendanceSession.id` equals the signed attendance session before any write.

When `PORTAL_SOURCE_BINDING_ENABLED=true`, call `assertPortalRequestSource(req, signed.mac)` before entering the write transaction. This must use sealed proxy headers and the current DHCP lease; do not read `ip` from the JSON body as source evidence. If source binding is disabled in a deployment, signed context checks still remain mandatory.

- [ ] **Step 4: Re-run the route test**

Run: `npm test -- tests/attendance-routes.test.ts`

Expected: no database writes for rejected requests; current valid attendance submissions and skip flow remain intact.

### Task 2: Bound body size and validate answers against the active form schema

**Interfaces:**

- Input: at most 16 KiB of JSON and an `answers` object.
- Schema source: `session.formSchema` after the active session is re-read under lock.
- Output: only schema-declared, correctly typed answers are persisted.

- [ ] **Step 1: Add failing tests for oversized and schema-invalid answers**

Cover `Content-Length` above 16 KiB, an actual streamed body that exceeds 16 KiB without a trustworthy length header, unknown answer IDs, invalid option values, non-string values for text fields, excessively long values, and malformed answer shapes. Assert these return 413 or 422 and do not write a registration.

Add a positive case for every form field type currently used by `FormFieldDefinition`, including optional fields and multi-select if that type exists. Do not invent accepted types that are absent from the schema.

- [ ] **Step 2: Run the focused route test and confirm validation cases fail**

Run: `npm test -- tests/attendance-routes.test.ts`

Expected: oversized payloads and undeclared or malformed fields are accepted or persisted before the fix.

- [ ] **Step 3: Enforce bounded JSON parsing and schema validation**

Read no more than 16 KiB plus one byte from the request stream before parsing; reject larger input with 413. Validate JSON shape, answer count, field IDs, field types, option membership, and string lengths against the active session's form schema. Reject unknown keys rather than storing them. Apply explicit length limits to the configured display-name and identity fields while preserving valid existing form schemas.

Keep validation inside the locked transaction after session re-resolution. Preserve the existing required-field error format so the mobile form can display field errors. Store only validated answers and do not log values.

- [ ] **Step 4: Re-run attendance route and policy tests**

Run: `npm test -- tests/attendance-routes.test.ts tests/attendance-policies.test.ts tests/attendance-concurrency.test.ts`

Expected: valid form submissions, duplicate identity handling, reconnect behavior, and concurrent registration safety pass; invalid payloads produce no writes.

### Task 3: Protect the meeting attendee flow end to end

- [ ] **Step 1: Add regression coverage for meeting-scoped tokens**

In `tests/meeting-hotspot-runtime.test.ts` or the existing route harness, prove a signed token is accepted only while its meeting is active, its effective Portal template is published, and its network scope resolves to one unambiguous attendance session. Cover an ended meeting, an ambiguous SSID, and a valid token after the 13:30 campaign reset epoch changes.

- [ ] **Step 2: Check the renderer still supplies its signed context**

Review `src/components/renderer/flow-runtime.ts` and the form submit caller. Confirm it passes the current `portalSessionId` and matching network identity. Keep identity data out of any client-side trust decision; server verification remains authoritative.

- [ ] **Step 3: Run focused meeting and attendance regressions**

Run: `npm test -- tests/meeting-hotspot-runtime.test.ts tests/meeting-wifi-policy.test.ts tests/meeting-wifi-worker.test.ts tests/attendance-routes.test.ts tests/attendance-policies.test.ts tests/attendance-concurrency.test.ts`

Expected: attendance forgery is blocked while meeting ownership, restoration, and valid attendee submissions remain unchanged.

## Operational acceptance

- Submit the form from a phone connected to the meeting WLAN; verify one PRESENT record is created with the expected MAC and meeting.
- Replay the same request with no token, an altered MAC, an altered meeting ID, and an expired token; verify each is rejected and creates no record.
- Verify the meeting worker still enables only the intended AP group and restores its snapshot after the meeting.
- Complete a physical iPhone and Android run through WiFi join, Portal, attendance submit, Internet, and roaming before marking the meeting flow accepted.

## Implementation status — 11/11/2026

Code and deployment evidence are recorded in [the completion report](../../audits/2026-11-11-hotspot-hardening-completion.md). Implementation includes cross-review findings beyond the original plan: current AP verification, one attendee identity per MAC under the session lock, response no-store, and fixed error logging without submitted data. Secrets are never included in the report. Shared Git history cleanup and physical-device popup acceptance are tracked separately; no Git history rewrite or automatic popup guarantee is claimed.
