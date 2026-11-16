# Portal Secret and Redirect Hardening Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven-development or executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Remove exposed signing material, make Portal session signing fail closed, and stop public legacy MikroTik requests from choosing an arbitrary redirect destination.

**Architecture:** Rotate credentials before deleting their exposed copies. Use one shared, validated JWT secret reader for admin and Portal signing. At the legacy connect boundary, accept only an intended redirect from trusted campaign/router configuration; never let a public request select an external host.

**Tech Stack:** TypeScript, Next.js App Router, Vitest, Git secret-management workflow.

**Spec:** [2026-11-11-hotspot-meeting-room-security-report.md](../../audits/2026-11-11-hotspot-meeting-room-security-report.md), P0 “Bí mật yếu nằm trong file được theo dõi bởi Git”, P2 “Khóa ký Portal có fallback công khai”, and P2 “Redirect ngoài miền từ tham số request ở nhánh legacy”.

## Global Constraints

- Never print, copy into documentation, or commit any secret value found in `.env.backup`, Git history, logs, or deployment configuration.
- Rotate every exposed credential before removing the file or rewriting history; include application JWT, database, UniFi/Controller, MikroTik, object storage, and any other populated service credentials.
- Treat existing admin JWTs and signed Portal sessions as invalid after JWT secret rotation; deploy the new value consistently to all app instances and restart them together.
- Do not rewrite shared Git history without coordinating all remotes, clones, CI jobs, and deployment checkouts. Removing a file from the current tree alone does not erase history.
- Preserve admin-configured campaign redirects that pass the existing trusted configuration path.
- Read the relevant current Next.js guide under `node_modules/next/dist/docs/` before changing route or startup code, as required by this repository's `AGENTS.md`.

## File Structure

- Operational remediation: tracked `.env.backup`, Git history, deployment secret store, and affected service credentials.
- Modify `src/lib/auth.ts` or a shared secret utility: expose one fail-closed JWT secret reader without returning the raw value in error messages.
- Modify `src/lib/attendance/runtime.ts`: use the shared secret reader for HMAC Portal session signing and verification.
- Modify `src/app/api/connect/route.ts` and, if appropriate after caller review, `src/lib/redirect-url.ts`: constrain the legacy client redirect at the request boundary.
- Modify `tests/admin-access.test.ts`, `tests/meeting-hotspot-runtime.test.ts`, and `tests/campaign-hotspot-portal.test.ts`: cover secret failure and redirect policy.

### Task 1: Rotate exposed credentials and remove the tracked backup safely

- [ ] **Step 1: Inventory key names and history without displaying values**

Use a secret scanner and Git history inspection configured to report filenames, key names, commit IDs, and fingerprints only. Do not run commands that dump `.env.backup` contents to terminal output. Record affected systems and owners in the incident ticket, not in this repository.

- [ ] **Step 2: Rotate exposed credentials at their issuing systems**

Issue new independent values for every populated credential in the tracked backup, update the deployment secret store, deploy the new values, and revoke the previous values. Rotate the JWT secret first as part of the coordinated deployment so all app instances agree; expire admin tokens and Portal sessions signed with the prior key. Verify Controller, router, database, storage, and other service connections with a least-privilege health check that does not expose credentials.

- [ ] **Step 3: Remove the backup from the current tree and prevent reintroduction**

Remove `.env.backup` from the repository and add a narrowly scoped ignore rule for local secret backups. Confirm `.env` remains untracked and ignored. Scan staged files for secrets before creating a remediation commit.

- [ ] **Step 4: Coordinate history cleanup and verify clones**

After the new credentials are active and all maintainers have a re-clone/rebase plan, rewrite history to remove `.env.backup`, force-update approved remotes, invalidate CI caches/artifacts containing the file, and verify with a history-aware secret scanner. If rewriting history cannot be coordinated immediately, keep all old credentials revoked and track the history cleanup as an incident action.

### Task 2: Fail closed for all Portal and admin JWT signing

- [ ] **Step 1: Add failing secret-configuration tests**

Cover missing `JWT_SECRET`, the known placeholder `change-me-in-production`, whitespace-only input, and a valid configured secret. Assert no signed Portal token is issued and no signature check silently uses a fallback when configuration is invalid.

- [ ] **Step 2: Run the focused signing tests and confirm the fallback path is exposed**

Run: `npm test -- tests/admin-access.test.ts tests/meeting-hotspot-runtime.test.ts`

Expected: the tests demonstrate inconsistent handling between admin auth and Portal session signing before the fix.

- [ ] **Step 3: Share a validated secret reader and fail at startup or request boundary**

Create or export one helper that rejects absent, placeholder, and too-short secrets with a stable configuration error. Use it in both admin JWT signing and `makePortalSessionId`/`readPortalSessionId`; never fall back to a public string. If project startup validation can report the configuration issue without leaking the value, fail during startup; otherwise fail closed at the signing boundary and return a generic service-unavailable response.

- [ ] **Step 4: Re-run signing and auth regressions**

Run: `npm test -- tests/admin-access.test.ts tests/admin-login-security.test.ts tests/meeting-hotspot-runtime.test.ts tests/attendance-routes.test.ts`

Expected: valid configured signing remains compatible; missing/placeholder configuration cannot authenticate or mint Portal sessions.

### Task 3: Constrain the legacy MikroTik redirect

- [ ] **Step 1: Add failing tests for arbitrary client redirects**

In `tests/campaign-hotspot-portal.test.ts` or a focused connect-route test, cover attacker-controlled `redirectUrl` values in query and form requests, protocol-relative URLs, credentials in URL authority, unexpected ports, and a trusted configured campaign destination. Assert the legacy route never redirects to an untrusted origin. Preserve the UniFi signed-session path and its campaign-configured redirect.

- [ ] **Step 2: Run the focused redirect test and confirm the current boundary is permissive**

Run: `npm test -- tests/campaign-hotspot-portal.test.ts`

Expected: at least one public `redirectUrl` case currently reaches the redirect response.

- [ ] **Step 3: Resolve redirect only from trusted campaign or router state**

At `src/app/api/connect/route.ts`, stop treating public query/form `redirectUrl` as authoritative in the legacy MikroTik branch. Resolve the campaign's persisted redirect or a router-origin login target obtained through the existing trusted request context, then validate scheme, host, credentials, and allowed origin before redirecting. Keep admin-configured campaign destinations working. Do not apply a blanket same-origin restriction to the shared normalizer if other trusted callers use legitimate external campaign destinations.

- [ ] **Step 4: Re-run Portal connect redirect regressions**

Run: `npm test -- tests/campaign-hotspot-portal.test.ts tests/campaign-hotspot-targets.test.ts tests/connect-button.test.ts tests/portal-recovery.test.ts`

Expected: arbitrary caller redirects are rejected or replaced with the trusted destination; valid signed UniFi and configured campaign behavior remains intact.

### Task 4: Verify no credential or redirect regression remains

- [ ] **Step 1: Run the secret scanner over the working tree and reachable Git history**

Use the approved scanner in redacted mode. Expected: no active credential or JWT private signing value is reported. Review findings without printing matched values.

- [ ] **Step 2: Re-run the focused security suites**

Run: `npm test -- tests/admin-access.test.ts tests/admin-login-security.test.ts tests/meeting-hotspot-runtime.test.ts tests/attendance-routes.test.ts tests/campaign-hotspot-portal.test.ts tests/campaign-hotspot-targets.test.ts`

Expected: all suites pass with the rotated secret configured and the legacy redirect boundary constrained.

- [ ] **Step 3: Confirm deployment and repository hygiene**

Verify every production app instance uses the same new secret, old JWTs no longer validate, `.env.backup` is absent from the current tree and approved Git history, and all affected service credentials have been revoked and replaced. Verify test output, logs, and incident notes contain no credential values.

## Implementation status — 11/11/2026

Code and deployment evidence are recorded in [the completion report](../../audits/2026-11-11-hotspot-hardening-completion.md). Implementation includes cross-review findings beyond the original plan: current AP verification, one attendee identity per MAC under the session lock, response no-store, and fixed error logging without submitted data. Secrets are never included in the report. Shared Git history cleanup and physical-device popup acceptance are tracked separately; no Git history rewrite or automatic popup guarantee is claimed.
