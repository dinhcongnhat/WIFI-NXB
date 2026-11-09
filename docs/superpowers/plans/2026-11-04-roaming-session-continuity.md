# Roaming and session continuity — 2026-11-04

Objective: preserve one authenticated MAC session while the device moves between APs advertising the same managed campaign WLAN; keep the original deadline and manual/work-session Reset behavior. Review RF with 58/60 U7 LR online; protect both T11 AP configurations.

1. Snapshot controller/APs, durable sessions, grants and session policies. Read router health without mutations. Compare AP radio configs, channel occupancy and passive neighbor evidence; no active scans or global reprovision.
2. Add regression tests for same-MAC/AP-change recovery, unchanged expiry, pending propagation, concurrency, wrong WLAN/site/campaign, no prior consent, expiry and Reset. Add API bypass and worker tests. Run tests red before implementation.
3. Implement resume-only recovery under the existing per-MAC lease. Validate current managed WLAN + live association; only active, unexpired ordinary sessions qualify. Preserve authorization/expiry timestamps, bound native grant to remaining time and recheck reset epoch before/after grant. Do not convert MAC to a permanent exemption.
4. Integrate recovery before rendering portal; add a bounded background reconciler for live clients so an AP change can restore access without requesting a new click. Cache/expiry/reset workers continue to enforce deadlines. Keep AP change separate from campaign/WLAN changes.
5. Validate strict live AP identity and improve handling of stale controller AP evidence if reproduced. Do not relax wrong-WLAN/security checks.
6. Review RF agent findings and apply only justified radio changes to non-T11 APs under lease, with backups and readback. Avoid all-AP channel churn. Verify T11 configurations unchanged.
7. Run relevant unit/API tests, typecheck and focused browser regressions. Build app image from current production with only reviewed sources; deploy backend/frontend, verify health, worker status, live expiry and controlled read-only portal continuation. Avoid resetting live users for validation.
8. Write deployment/RF report with exact evidence, current limitations, rollback image and radio snapshots. Phone roaming/pop-up behavior requires a user walk test; never claim zero interruption from server-only checks.
