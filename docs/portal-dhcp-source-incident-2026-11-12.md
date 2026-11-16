# Portal discovery incident — 12 November 2026

## Cause

The user's Mẫu 2 recovery screen originated in the initial `/api/portal` fetch. Production access logs showed repeated HTTP 503 for private WiFi clients. Backend timing stopped in source validation, before template resolution. The saved default MikroTik was SWITCH T2, `192.168.0.5`, an SSH-only access switch; its REST DHCP read failed. Existing audit history records `connection.update` changing its `isDefault` from false to true at 07:33:05 UTC / 14:33:05 ICT. This establishes when configuration changed, without attributing who or why.

`readPortalLeases` and CAPPORT deliberately read the saved default router. ROUTER 1, `192.168.0.2`, returned 307 leases on the configured `dhcp-lan` server. Other reachable managed switches and ROUTER 2 returned no DHCP leases. The failure therefore preceded Mẫu 2 layout, video loading and native grant work.

## Repair

At approximately 15:42 ICT, restored the application default MikroTik from SWITCH T2 to ROUTER 1 using a database transaction, the existing network-connections advisory lock and expected-old-default/target-role checks. An audit entry `portal.dhcp-source.restore-default` was written atomically. Only `isDefault` flags and audit storage were changed. No router/controller/AP configuration was written; no DHCP lease or active native grant was removed; source binding remained enabled. Backend and workers were not restarted.

## Verification

- Fresh source checks for all three recently failing private addresses passed through the running backend's existing source guard, including sealed request identity verification. Each wrong-MAC control failed with HTTP 403 / `DHCP_IDENTITY_CHANGED`.
- Source, CAPPORT evidence and saved-connection regression tests: 67 passed across three files. No source change was needed for this incident.
- After correction, two actual WiFi clients received Portal HTTP 200 and completed connect/status readiness (HTTP 200), then signed redirect (HTTP 302). First ready responses followed connect admission by approximately 1.5 and 2.2 seconds. These were observed natural client requests, not simulated grants initiated by testing.
- User confirmed: “Đã vào được Internet”. No claim that every device or future upstream failure is covered.
- Backend image/start time remained `sha256:d97a6738cf7ec7ceeef772f6eb25579f8d207d1d00ebe1409725b18289745840`, `2026-11-11T16:48:30.27243616Z`.
- Separately deployed the tested CMS toolbar frontend only. Mẫu 4 layout hash, revision and update time matched immediately before/after that deployment. See the CMS consolidation report.

## Operational invariant

The application default MikroTik must be the authoritative DHCP router while source binding and CAPPORT use that default. Inventory switches can be managed by their saved connection IDs without making them the default router. The application currently does not have a separate DHCP-router selector; changing the default can affect Portal discovery again.
