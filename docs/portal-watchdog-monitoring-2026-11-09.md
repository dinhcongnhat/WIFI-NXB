# Portal watchdog and operational evidence — 2026-11-09

Changes implemented in the application source:

- DHCP capacity/conflict collection now independently reads RouterOS `/ip/dhcp-server/alert`. Unknown server MACs are separate from ARP-conflict leases. Unconfigured/unsupported alert monitoring is explicitly warned, never reported as a healthy zero. The collector remains read-only and preserves DHCP capacity samples when only the Alert endpoint fails.
- Session-worker `legacyBlocked` reports foreign connection/site and historical absent invalid-scope records separately from current `blocked` work. Both remain visible as needs-attention; no record is archived or granted from absence alone. Present clients and malformed ledger keys remain current blocked work.
- Discovery recovery requires authenticated AP radio evidence and fresh receive-byte counters. Two observations at least 30 seconds apart must prove increasing receive traffic on the same AP. Missing counters, administrative blocks, consent already present, recent Portal activity, occupied AP pulse, or failed Portal health prevents a reconnect.
- A gap over two minutes resets the observation window. A Redis reservation bounds simultaneous pulses across MAC leases to one per AP. The per-device/per-period marker is consumed before issuing the pulse, so a crash cannot replay a reconnect; durable guest-pulse recovery continues to own unblock.
- The existing 13:00 rolling queue and 00:59 cutoff policy are unchanged. No watchdog creates consent or grants Internet from a DHCP lease.
- SSH-only managed switches use the shared pinned read-only RouterOS helper instead of failed REST requests. Snapshot resource/interface health and DHCP-snooping/trusted-port metadata are collected. Pin changes, identity mismatches, and missing resource evidence fail closed.
- When durable grants are enabled, `portal-grant:status` is monitored for heartbeat, accepted grant age over 15 seconds and retry/recovery age over 60 seconds. No new AP polling is introduced by these alerts.

Verification is application-level. No production lease, administrator credential, MFA enrollment, VLAN, AP settings or database ledger was changed by this work. Runtime DHCP Alert enablement, source-port containment and SSH pins must be supplied by the network rollout. Syslog ingestion/redaction/rotation tests validate application ingestion but do not prove that a syslog-ng daemon is running or accepting production traffic; no syslog container was running during this implementation check. MFA support/enrollment and production TLS credential migration are outside this implementation slice.

## Optional administrator MFA

Application MFA is implemented as opt-in TOTP enrollment at `/admin/security` for ADMIN/OPERATOR accounts. `ADMIN_MFA_ENABLED=true` enables enrollment UI/API. Existing enrolled accounts remain protected when that flag is off. Migration `20261109155000_admin_mfa` adds `mfaEnabled` and `mfaGeneration` to `admins` and must run before deploying the regenerated Prisma client.

Enrollment requires the current password, a 6-digit authenticator proof within ten minutes, and creates eight one-use 128-bit recovery codes. Secrets use the existing AES-GCM credentials key; recovery codes are account-bound SHA-256 hashes. Enrollment and disable are audited without secrets/codes. Post-enrollment login verifies the password and returns an MFA-required response without a JWT or cookie; a second request with a valid unused TOTP/recovery code yields a full session. All attempts use the shared rate limiter. PostgreSQL advisory locks serialize code consumption. Generation checks invalidate pre-enrollment and previous-generation JWTs, including after disabling MFA. Turning MFA off requires password and another unused proof.

No administrator was enrolled and no production credentials were changed by this implementation. Keep the encryption key backed up securely. Never recover an administrator by editing only the enabled flag: account/setting generation state must remain consistent. End-to-end browser enrollment and a real authenticator/recovery test are still required in canary before encouraging production enrollment.
