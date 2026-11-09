# Reset fencing and CAPPORT implementation plan

> **For agentic workers:** Execute each owned task with red/green tests and independent review. Parallel tasks must not edit each other's files.

**Goal:** Prevent expired grants and old reset work from affecting new sessions, and deliver a client-isolated RFC 8908 API with a verified RouterOS Option 114 rollout procedure.

**Architecture:** Keep the installed, verified UniFi legacy adapter. Fence each mutation by MAC lease and session generation/reset epoch; reconcile uncertain outcomes with fresh controller/AP evidence. CAPPORT is a read-only observer behind an authenticated source-preserving proxy, corroborating source IP with DHCP and UniFi/AP records.

**Tech Stack:** Next.js, TypeScript, Prisma JSON settings, Redis leases, UniFi Network 10.6.109, RouterOS 7.24.5, Caddy.

**Spec:** User request in this thread, 2026-11-05: six tasks and nine deliverables; live evidence in `docs/reset-capport-live-audit-2026-11-05.md`.

## Global constraints

- Reset at 00:59 and 13:00 Asia/Ho_Chi_Minh; persist UTC milliseconds.
- Preserve exemptions and original session deadlines across roaming.
- Never trust browser-supplied IP/MAC as client identity.
- No production router/controller configuration writes or live-wide reset. The application deployment follows verification; its scoped session reconciliation remains enabled.
- Source-preservation is currently false: HTTPS hairpin masquerade removes client IP. CAPPORT stays disabled until the documented rollout prerequisites pass.
- Do not alter T11 RF configuration or unrelated dirty workspace files.

## Task 1: Verify production evidence

Files: `docs/reset-capport-live-audit-2026-11-05.md`; private `.tmp/reset-capport-20261105/` evidence.

- [x] Read actual controller sysinfo, installed action handlers and RouterOS version/configuration, using read-only calls.
- [x] Correlate ledgers, native guest grants, controller stations and selected authenticated AP snapshots.
- [x] Distinguish observed facts from unprovable past 13:00 radio/OS behavior.

## Task 2: Reset/session correctness

Files: `src/lib/network/campaign-session-{policy,management,worker,roaming}.ts`, `campaign-sessions.ts`; their test files.

- [x] Reproduce same-scope stale-generation expiry and reset/login races using barriers in mocked persistence; old operations must perform no native mutation on a replacement generation.
- [x] Save an additive authorization reset epoch. Preserve new-period grants during old sweeps and fresh same-reset logins during manual target iteration.
- [x] Replace round-up native caps with conservative whole-minute caps; verify native end evidence before reporting success. Do not grant a minute when insufficient time remains.
- [x] Preserve exemptions; never treat a stale controller association as proof of physical reconnect when the AP reports offline.
- [x] Add bounded fast retry/backoff plus durable reconciliation, safe failure categories and recent-due priority.
- [x] Run session policy, management, worker, roaming, API timeout/offline and reconnect suites with controlled UTC time around both boundaries.

## Task 3: CAPPORT protocol and trust

Files: `src/lib/network/capport.ts`, `capport-identity.ts`, `src/app/api/captive/route.ts`, `tests/capport*.test.ts`.

- [x] Implement read-only per-client status from authenticated proxy source IP, fresh DHCP active binding, unique UniFi station, owned guest WLAN, AP identity and native grant evidence.
- [x] Refuse missing proxy authentication, source NAT, ambiguous bindings and unavailable infrastructure without leaking another client's state.
- [x] Return HTTPS portal URL, `application/captive+json`, `no-store`, captive state and bounded seconds remaining. Never resume/authorize a grant through GET.
- [x] Test spoofed query/header inputs, cache isolation, post-reset epochs, expiry, roaming, exemptions and outages.

## Task 4: Deployment boundary and operator deliverables

Files: `deploy/Caddyfile.wifi-domain`, `compose.wifi-domain.yml`, `.env.example`, `docs/reset-capport-2026-11-05.md` and staged RouterOS scripts.

- [x] Prepare proxy header overwrite/seal only for `/api/captive`; expose only the needed secret to Caddy. Validate real Caddy configuration and isolated forged-header behavior.
- [x] Leave CAPPORT feature/source-preservation flags false by default; prepare source-preserving DNS/Option 114 changes for review, preserving Option 43 and other SSIDs.
- [x] Publish root causes, patch file list, no-DDL/additive-JSON compatibility, iPhone test steps, read-only RouterOS commands, validation gates and rollback.
- [x] Run combined tests/typecheck/build. Record exact results and production rollout status; do not claim iOS popup verification without a physical phone test.
