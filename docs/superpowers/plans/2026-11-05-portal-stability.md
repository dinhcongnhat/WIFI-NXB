# Portal stability — 2026-11-05

1. Capture controller, sessions, guest settings, AP trust and TLS evidence privately; no network changes during diagnosis.
2. Reproduce CMS progress overflow on the actual published layout. Fix progress inside the original button footprint; mobile browser geometry assertions.
3. Repair expiry queue fairness/idempotent offline reconciliation with unit tests and mocked replay. Prioritize live due clients and preserve exact deadlines, per-MAC leases and Reset behavior.
4. Corroborate changed SSH keys for both T11 APs via current controller IP/MAC, router ARP and authenticated AP identity before rotating application pins. Preserve both radio tables and memberships.
5. Disable arbitrary-HTTPS interception for managed external portals while keeping the public portal HTTPS and HTTP captive detection. Test reconciliation so later SSID creation retains this policy. Verify native AP rule/config readback.
6. Test bounded authorization retry and old callback behavior; do not equate remembered session with a new grant or permit unauthenticated Internet.
7. Review changes, focused tests/typecheck/browser tests, build from current image with reviewed sources, recreate backend/frontend only, production smoke. Record limitations: Auto-Join belongs to device OS; the server cannot forcibly enable it or guarantee OS popup timing.
