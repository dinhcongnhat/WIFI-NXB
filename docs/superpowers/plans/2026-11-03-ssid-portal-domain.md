# SSID Portal Creation and Domain Implementation Plan

> **For agentic workers:** Use the existing delegated backend/domain tasks and execute the frontend/integration steps in this session. Do not commit unrelated working tree changes.

**Goal:** Create a managed open SSID with a published website portal directly from the admin UI; serve administration and authentication on wifi.nxbctqg.net when public HTTPS is ready.

**Architecture:** A separate audited, idempotent managed-create handler coordinates disabled WLAN creation, published-template campaign, external portal, DNS allowlist, guest ownership and verified enable-last. Existing ordinary SSID mutations keep their response contract. Add a dedicated TLS proxy without changing DHCP, bridges, PPPoE or existing entry HTTP binding.

**Tech Stack:** Next.js 14, Prisma SystemSetting operations, Redis shared worker lease, UniFi 10.6 API, Docker/Caddy, Vitest/Playwright.

**Spec:** User request in this session: create SSID with Portal checkbox, use web template instead of UniFi default, domain wifi.nxbctqg.net / 103.238.68.47.

## Global constraints

- Preserve MikroTik DHCP, PPPoE, interfaces and bridges. Public forwarding requires resolving the standing restriction before changing NAT.
- Preserve dirty work and existing user-deleted backup files.
- Do not enable a new open WLAN before custom portal and campaign ownership are verified.
- Do not switch public portal origin until valid public HTTPS and preauthentication reachability are verified.

## Task 1: Audited managed create

Files: `src/app/api/unifi/ssids/route.ts`, new `src/lib/network/ssid-portal*.ts`, narrow explicit setup option in `campaign-portal-setup.ts`, new unit tests.

- [x] Write failing tests: invalid template/password creates nothing; failure leaves WLAN disabled; repeat request reuses operation; enable follows portal/IP allowlist/guest ownership readback; unrelated guest policy is not overwritten.
- [x] Implement `portal:{enabled:true,templateId,redirectUrl,campaignName?,requestId}` create contract. Return `portal:{status,campaignId,wlanConfId,requestId,message}` with actionable partial state and audit ID.
- [x] Use existing shared lease and persisted operation ownership; reserve campaign ID before side effects. Never delete resources blindly after ambiguous controller timeouts.
- [x] Run related unit tests and TypeScript.

## Task 2: Create dialog

Files: `src/app/admin/unifi/ssids/page.tsx`, optional focused component, `tests/e2e/ssid-portal-create.spec.ts`.

- [x] Run new Playwright cases against current build and observe missing Portal checkbox/dialog behavior.
- [x] Add Portal checkbox, published template selector and required redirect URL. Force open security, submit separate `portal` intent, not raw guest flag. Show no default-controller promise without server readback.
- [x] Save a request ID and immutable submission for retry when server returns partial resource IDs. Keep dialog open on pending; prevent duplicate WLAN creation.
- [x] Show completion/pending inline with campaign navigation, and pass scoped connection/site through existing networkFetch.
- [x] Run browser cases for success, validation and retry.

## Task 3: Public domain

Files: `compose.wifi-domain.yml`, `deploy/Caddyfile.wifi-domain`, runtime domain environment/entry configuration after verification, deployment report.

- [x] Verify DNS A, egress public IP, public HTTP/HTTPS and existing port binding.
- [x] Validate additive Caddy 443-only proxy and TLS-ALPN challenge configuration.
- [x] Determine public TCP443 route and any required narrowly scoped NAT authorization without modifying protected network configuration.
- [x] After external HTTPS works, update app public origin, entry redirect origin and owned UniFi preauthorization entries; retain old access during rollout.
- [x] Verify public admin, portal callback, static/media and health on new domain. If routing access is unavailable, report the exact blocker and leave working portal origin intact.

## Task 4: Release

- [x] Build patch image from current production; compare source hashes.
- [x] Run relevant unit tests, TypeScript and portal/create browser regression suites.
- [x] Deploy backend/frontend only; apply additive HTTPS service only if routing condition is met.
- [x] Check production APIs, worker status and controller readback without disconnecting unrelated users.
- [x] Record actual completion, remaining infrastructure prerequisite, validation counts and rollback image.

Outcome: the user explicitly authorized the three HTTPS rules; proxy/certificate, preauthentication staging, new public origin and image deployment completed. Validation and physical-radio limits: docs/ssid-portal-domain-2026-11-03.md.
