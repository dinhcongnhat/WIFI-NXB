# Hotspot Reset and Mobile Recovery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development or executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Make captive state and reset recovery understandable on mobile while preserving the existing per-device reset and explicit-consent model.

**Architecture:** Keep the backend reset worker authoritative for grant state, and keep CAPPORT read-only. Extend its status response so supported clients can display session time and a Portal link, then replace the invisible Portal loading state with a visible, accessible recovery screen.

**Tech Stack:** Next.js App Router, TypeScript, React, Vitest, Playwright.

**Spec:** [2026-11-11-hotspot-meeting-room-security-report.md](../../audits/2026-11-11-hotspot-meeting-room-security-report.md), sections “Điều gì xảy ra ở mốc 13:30” and “Rủi ro và lỗ hổng theo mức độ”.

## Global Constraints

- Keep reset times at 00:59 and 13:30 Asia/Ho_Chi_Minh.
- Keep GET /api/captive read-only; it must not create, renew, revoke, or extend a grant.
- Keep native guest grants at or below the durable Portal deadline.
- Require an explicit user action before reauthorization; a CAPPORT poll is never consent.
- Preserve DHCP leases and avoid global DHCP, DNS, NAT, WAN, SSID, or firewall changes.
- Treat OS captive popup behavior as best effort. Always provide a visible way to open the Portal manually.
- Make every primary mobile action at least 48 CSS pixels high.

---

## File Structure

- Modify src/lib/network/capport.ts: project the current grant deadline to CAPPORT fields.
- Modify src/app/portal/page.tsx: render visible loading, retry, and recovery states.
- Create src/components/portal/PortalRecoveryState.tsx: own the mobile recovery copy and actions.
- Modify tests/capport.test.ts and tests/capport-evidence.test.ts: cover expiry and remaining-time policy.
- Create tests/e2e/portal-mobile-recovery.spec.ts: cover visible wait and manual Portal recovery.

### Task 1: Report the actual CAPPORT session deadline and renewal capability

**Files:**
- Modify: src/lib/network/capport.ts:13-31
- Test: tests/capport.test.ts
- Test: tests/capport-evidence.test.ts

**Interfaces:**
- Consumes: CapportEvidence and capportState(evidence, now).
- Produces: CapportState with optional can-extend-session. The current Portal does not support early renewal of an active grant, so valid sessions explicitly report false. Expired sessions report captive=true with the Portal link.

- [ ] **Step 1: Add a failing expiry projection test**

~~~typescript
it('does not offer early extension when the Portal only reauthorizes expired grants', () => {
  const active = evidence();
  active.session = { ...active.session, expiresAt: now + 30_000 };
  const state = capportState(active, now);
  expect(state).toMatchObject({
    captive: false,
    'seconds-remaining': 30,
    'can-extend-session': false,
  });
});

it('does not advertise an active session after its reset deadline', () => {
  const active = evidence();
  active.session = { ...active.session, expiresAt: now };
  const state = capportState(active, now);
  expect(state).toMatchObject({ captive: true });
  expect(state).not.toHaveProperty('seconds-remaining');
});
~~~

- [ ] **Step 2: Run the focused tests and confirm the new assertion fails**

Run: npm test -- tests/capport.test.ts tests/capport-evidence.test.ts

Expected: the remaining-time assertion passes where it already exists, and the explicit can-extend-session=false assertion fails because the field is not present.

- [ ] **Step 3: Add the optional CAPPORT field without changing grant state**

~~~typescript
export interface CapportState {
  captive: boolean;
  'user-portal-url': string;
  'seconds-remaining'?: number;
  'can-extend-session'?: boolean;
}
~~~

Set can-extend-session=false in the successful active-session branch that sets captive=false. Do not advertise true until a tested early-renewal flow is implemented; current active discovery bypasses to the configured destination. Keep captive=true responses free of seconds-remaining, and do not call authorization or session mutation functions from capportState.

- [ ] **Step 4: Run the focused tests**

Run: npm test -- tests/capport.test.ts tests/capport-evidence.test.ts

Expected: PASS, including cases for expired, exempt, stale, reset, and valid timed sessions.

- [ ] **Step 5: Commit only this task**

~~~bash
git add src/lib/network/capport.ts tests/capport.test.ts tests/capport-evidence.test.ts
git commit -m "feat: expose timed portal extension state"
~~~

### Task 2: Show a visible mobile state while AP authorization is pending

**Files:**
- Create: src/components/portal/PortalRecoveryState.tsx
- Modify: src/app/portal/page.tsx:17-25, 70-117
- Test: tests/e2e/portal-mobile-recovery.spec.ts

**Interfaces:**
- Consumes: the existing Portal loading/error state, UNIFI_CLIENT_PENDING response, retry callback, and current /portal query.
- Produces: PortalRecoveryState({ title, message, retry, portalUrl, busy }): a visible mobile-first status card with a 48-pixel retry button and a same-origin Portal link.

- [ ] **Step 1: Write a failing browser test for pending AP confirmation**

~~~typescript
test('shows a visible waiting message while the AP confirms the client', async ({ page }) => {
  await page.route('**/api/portal?**', route =>
    route.fulfill({
      status: 409,
      headers: { 'content-type': 'application/json', 'retry-after': '1' },
      body: JSON.stringify({
        success: false,
        code: 'UNIFI_CLIENT_PENDING',
        error: 'Đang chờ điểm phát WiFi cập nhật kết nối của bạn.',
      }),
    }),
  );
  await page.goto('/portal?mac=02:00:00:00:00:01&ssid=Guest&apMac=02:00:00:00:00:02&unifiSite=default');
  await expect(page.getByRole('status')).toContainText('Đang xác minh');
  await expect(page.getByRole('link', { name: 'Mở lại trang WiFi' })).toBeVisible();
});
~~~

- [ ] **Step 2: Run the focused browser test and confirm it fails**

Run: npm run test:e2e -- tests/e2e/portal-mobile-recovery.spec.ts

Expected: FAIL because the current Portal loading branch is screen-reader-only.

- [ ] **Step 3: Render a visible, accessible recovery state**

Replace the null Suspense fallback and sr-only-only loading return with PortalRecoveryState. Use a calm spinner, a visible status message, and a progress label. For UNIFI_CLIENT_PENDING, keep the existing bounded poll and show the server message. After the current 60-second deadline, show a visible retry action and a same-origin link to the current /portal URL. Keep the current URL query after sanitizing it through the existing URLSearchParams path; never copy an arbitrary host from the request.

Use role=status for non-error progress, role=alert for a terminal error, and a minimum height of 48px for both actions.

- [ ] **Step 4: Run the focused browser test**

Run: npm run test:e2e -- tests/e2e/portal-mobile-recovery.spec.ts

Expected: PASS for pending, retry, and timeout states at a mobile viewport.

- [ ] **Step 5: Commit only this task**

~~~bash
git add src/components/portal/PortalRecoveryState.tsx src/app/portal/page.tsx tests/e2e/portal-mobile-recovery.spec.ts
git commit -m "fix: show portal recovery state on mobile"
~~~

### Task 3: Verify recovery stays explicit and preserves the reset fence

**Files:**
- Modify: tests/e2e/portal-mobile-recovery.spec.ts
- Test: tests/campaign-sessions.test.ts
- Test: tests/campaign-session-worker.test.ts
- Review: src/lib/network/campaign-session-worker.ts, src/lib/network/campaign-sessions.ts, src/lib/network/unifi-guest-reconnect.ts

**Interfaces:**
- Consumes: CAPPORT response and visible Portal recovery screen from Tasks 1-2.
- Produces: regression coverage proving that polling never submits a grant and reset still requires a user action.

- [ ] **Step 1: Add a test that CAPPORT refresh does not authorize**

Assert that calling GET /api/captive for an expired session performs only evidence reads, returns captive=true, and does not call authorizeGuest, unauthorizeGuest, kickClient, or any persistence upsert.

- [ ] **Step 2: Add a mobile test for one explicit connect action**

After the visible recovery state is displayed, activate the Portal link, finish the existing consent/attendance flow, and assert that exactly one user click calls /api/connect. Assert that status polling alone does not call /api/connect.

- [ ] **Step 3: Run reset and CAPPORT regressions**

Run: npm test -- tests/campaign-sessions.test.ts tests/campaign-session-worker.test.ts tests/capport.test.ts tests/capport-evidence.test.ts

Expected: PASS; reset epochs, native grant ceilings, worker queues, and read-only CAPPORT behavior stay unchanged.

- [ ] **Step 4: Run the mobile browser suite**

Run: npm run test:e2e -- tests/e2e/portal-mobile-recovery.spec.ts

Expected: PASS at a 390px viewport with visible progress, retry, and Portal recovery actions.

- [ ] **Step 5: Commit only this task**

~~~bash
git add tests/e2e/portal-mobile-recovery.spec.ts tests/campaign-sessions.test.ts tests/campaign-session-worker.test.ts
git commit -m "test: protect explicit portal reset recovery"
~~~

## Operational acceptance after implementation

- Run a one-device reset with DHCP lease preserved and a person observing the phone.
- Record worker queue state, native grant readback, AP forwarding/association state, DHCP lease, and /api/captive response for that MAC.
- On iPhone and Android, verify the sign-in notification if it appears and verify the manual Portal link if it does not.
- Repeat with one sleeping phone and one phone that roams before opening the Portal.
- Do not declare universal automatic popup support; record device model/OS and what action opened the Portal.

## Implementation evidence — 2026-11-11

- Mobile recovery now shows discovery, AP wait, bounded timeout, retry, and a relative Portal link with a 48px touch target. Browser coverage confirms discovery does not grant access, timeout retry restores the landing page, and one explicit connect action submits once.
- The default afternoon boundary is 13:30 Asia/Ho_Chi_Minh when the environment override is absent; historical 13:00 configuration remains supported and explicitly covered.
- CAPPORT reports actual remaining time bounded by durable/native expiry, with can-extend-session=false. Early extension is not offered by the existing grant flow. Read-only polling is covered against controller and persistence mutations.
- Server-side reset and native-expiry confirmation cannot force a phone OS to show its captive popup. Physical iPhone/Android popup, sleeping-phone and roaming acceptance still require observed device trials; the manual /wifi discovery and Portal recovery path remains available.
- No Git commits are made as part of this implementation; deployment is managed by the parent task.

- Mobile app switching now retains an unfinished attendance form in a React memory provider keyed by meeting ID and normalized MAC. Token refresh still revalidates AP/reset context; successful submit/skip and a different loaded meeting clear the draft. A browser regression reproduces the original loss and verifies preserved answers are submitted with the refreshed token. No personal data is written to localStorage or sessionStorage.
