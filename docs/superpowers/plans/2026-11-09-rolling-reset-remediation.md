# Rolling reset and production remediation implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Replace simultaneous scheduled expiry with individually scheduled, bounded device resets; remediate the security, dependency and operational findings in the 09/11 audit.

**Architecture:** A stable MAC-derived offset spreads scheduled resets over a 20-minute window after a two-minute preparation interval. Native grants retain a bounded three-minute delivery allowance; the ledger remains the access deadline. Work-session epochs advance per device when its reset starts, while explicit administrator resets retain campaign-wide fences. Durable pulse recovery releases each block independently without occupying the reset worker during the hold. Migration of existing grants is paced and verifies current AP/native access before changing their future cutoff.

**Tech Stack:** Next.js/React, Prisma/PostgreSQL, Redis, UniFi legacy controller API with pinned AP SSH evidence, MikroTik DHCP REST, Caddy.

**Spec:** `docs/portal-security-performance-2026-11-09.md`, plus user instruction: reset by device/clusters after13:00, keep other devices online, fix all listed findings.

## Global constraints

- Preserve RF, stable roaming, SSID membership, DHCP leases and working clients outside their own reset turn.
- Keep HTTPS CAPPORT + HTTP discovery, existing video/attendance consent, ownership checks, per-MAC locking and manual-reset fences.
- Timezone Asia/Ho_Chi_Minh. Existing00:59 and13:00 become the start of each rolling reset window; offsets remain unchanged by IP/AP roaming.
- No success from Controller flags alone. MAC/WLAN/BSSID/hostapd/forwarding evidence remains fresh and pinned.
- Snapshot current dirty sources; do not reset unrelated edits or commit without request. Read code using CodeGraph first.
- Physical wiring and VLAN changes need actual topology evidence. Do not clear DHCP conflicts without confirming no owner, or pretend software repairs a cable.
- Source-enforcement rollout order: reload validated proxy seal first, then enable backend feature flags. Preserve source through LAN, frontend and backend.

## Task1: Stable individual schedule and epoch

Files: `src/lib/network/campaign-session-policy.ts`, `campaign-reset-policy.ts`, `src/lib/attendance/runtime.ts`, `capport.ts`; tests `campaign-session-policy.test.ts`, new `rolling-work-reset.test.ts`.

- [x] Red test: enable rolling schedule; generate100 MACs at12:00, verify multiple individual deadlines all between13:02 and13:22, identical across AP/IP changes.
- [x] Red test: a new consent at13:02 is valid through the next work boundary; a pre13:00 device remains valid until its own cutoff.
- [x] Implement optional MAC on `nextWorkSessionBoundary(now,mac?)`; unscoped calls keep base boundaries. Add bounded native grace only for records carrying validated rolling schedule metadata, never beyond campaign end.
- [x] Implement `campaignResetEpoch(db,campaignId,mac?)` with per-device work-reset marker and a fixed rollout baseline; manual reset prefix remains shared. Record device marker only inside its locked reset, not at13:00 for all devices.
- [x] Update all epoch callers with authoritative MAC; test old signed tokens cannot survive their own reset, unaffected MACs keep their epochs, admin reset still invalidates all intended clients.

Verification:
```sh
node node_modules/vitest/vitest.mjs run tests/campaign-session-policy.test.ts tests/rolling-work-reset.test.ts tests/capport.test.ts
```

## Task2: Grant migration, native deadline and paced worker

Files: `campaign-sessions.ts`, `campaign-session-management.ts`, `campaign-session-worker.ts`, `campaign-session-roaming.ts`, `campaign-session-prewarm.ts`; tests corresponding existing suites plus rolling scenarios.

- [x] Red tests: scheduled sweep at13:00 does not zero every expiry; not-yet-due MACs remain online; no expiry/consent extension on polling or roaming.
- [x] Pace migration of existing active grants (max2/tick), require current pinned AP forwarding and existing native grant, preserve `authorizedAt` and manual-reset epoch. Persist intent and cap finite native expiry before marking native migration ready.
- [x] Apply the individual deadline and native allowance consistently to connect, resume, prewarm and CAPPORT. A shorter campaign end remains strict.
- [x] Select max4 due clients globally and max1 per observed AP in a tick. Do not queue/sweep every owned MAC at a base boundary when rolling mode is active.
- [x] Verify sleeping/offline clients have no forced DHCP churn, and a fresh explicit post-boundary consent supersedes stale queued generations.
- [x] Classify only provably obsolete records separately; preserve ownership checks and retained evidence.

## Task3: Durable nonblocking pulse

Files: `unifi-guest-pulse.ts`, `unifi-guest-reconnect.ts`, `campaign-sessions.ts`; tests pulse/reconnect/session suites.

- [x] Red test: deferred pulse returns after block+native revoke but before8/10s hold, durable record remains blocking, independent recovery unblocks only at deadline.
- [x] Red tests: crash before release, block timeout, revoke failure, lost lease, foreign administrative block and newer consent never leave a stuck block or revoke a newer grant.
- [x] Add opt-in deferred release for rolling work resets only. Existing direct per-device test/reset keeps synchronous compatibility.
- [x] Reject/resume consent while an owned pulse is still blocking; worker must not kick again after deferring the pulse or after a new grant is accepted.

## Task4: Independent security/dependency/operations fixes

Delegated using `dispatching-parallel-agents` with disjoint file ownership.

- [x] Dependencies: supported patched Next/Node/React/Sharp, remove unused vulnerable packages, compatible Excel export, audit production and dev dependencies; async route context migration; align container tests.
- [x] Request security: proxy-sealed guest source + unique authoritative lease before discovery/resume/grant; atomic account/source admin rate limits; no arbitrary forwarded-header trust.
- [x] Operations: bounded alerts using existing monitor snapshots for DHCP pool/conflicts, worker freshness, uplink and certificate expiry; classify old records; minimize exposed MinIO/app ports after actual media-origin inventory. Prepare narrow management ACL without locking out known operators.
- [x] Integrate and review changes; do not deploy untested majors, blind VLAN moves or client resets.

## Task5: Integrated acceptance and deployment

- [x] Run fake-clock many-MAC13:00 simulation: online, sleeping, offline-return, AP transition, worker restart, newer grants and manual resets; validate no common native cutoff or epoch fence.
- [x] Run relevant unit/integration suites and TypeScript on same Node/dependencies as production; build image; verify audit clean or explicitly classify unrepaired upstream/hardware findings.
- [x] Stage/review runtime sources and config; private backups of database/.env/Controller-related state; compare hashes and changed scope.
- [x] Proxy source sealing first, then app feature flags and reviewed image; no migration/reset command that cuts guests. Migrate only existing verified active future schedules in paced batches; confirm prewarm recovery before the next boundary.
- [x] Verify health, positive/negative captive state, source spoof denial, authentication limits, preserved DHCP/RF config and worker backlog. Do not physically reset user phone without a present test request.
- [x] Write implementation/verification report with actual rollout window, remaining physical work, and evidence; keep raw logs/secrets private.

## Execution results and scope limits

Implemented and deployed v2 on2026-11-09 at19:31 Vietnam time;1347 tests pass,7 skipped,14 browser checks pass, npm audit0. See `docs/rolling-reset-production-2026-11-09.md` and `outputs/rolling-reset-production-2026-11-09-verification.json`. A present-device migration selection was added after runtime evidence showed absent-device probes entering the migration queue.

Classification remains reporting-only: the available evidence does not establish safe deletion/archival of the historical foreign-scope records. They remain explicitly unverified. Operational hardening does not claim completed MFA enrollment, VLAN migration, trusted management TLS, automatic static-certificate renewal, physical link repair, or real-phone13:00 acceptance. These require the corresponding operator/device/issuer or physical evidence documented in the report; no false ownership or healthy status was introduced to mark them resolved.
