# Scheduled expiry: AP reconnect correction — 2026-11-06

## Evidence and cause

Test target: NXBST-2026, one consenting iPhone, MAC `e2:d7:1e:a5:60:95`, DHCP `192.168.1.51`. This test expires only its existing session; it does not change the campaign reset schedule, router time, DHCP lease, exemptions, or other clients.

At 10:10:51 Vietnam time an operator queued this session through the ordinary background expiration worker. By 10:11:17 the controller's native grants had expired, but the durable session remained `waiting`; it was still waiting at 10:15. The user confirmed WiFi stayed associated and Portal did not appear. DHCP stayed bound.

A pinned SSH scan found the phone on T5 - 502 (`a4:f8:ff:30:65:ee`, management `.0.56`), while the session still pointed at T6 - 605 (`a4:f8:ff:32:d1:0d`) and the controller station list had lost the client. The actual AP still contained the MAC in `guest_authorized_mac`, even though the controller native grant had expired.

Three defects affected this path:

1. Fresh `waiting` reset sessions were excluded from the foreground queue and competed with historical offline records in the small background batch.
2. Reconnect checked only the recorded AP; after roaming, finding no station there was treated as offline instead of locating its current association.
3. AP deauth relied on the telemetry `station.authorized` flag, which can lag forwarding enforcement. The forwarding ipset is the relevant precondition.

## Patch

- `campaign-session-worker.ts`: prioritize all recently expired/reset sessions, including `waiting`; retain historical rotation for older records.
- `unifi-guest-reconnect.ts`: for a recent reset whose recorded AP no longer sees the client, discover the exact MAC on online APs advertising the same guest WLAN. Require pinned SSH and identity verification, enforce bounded batches/deadline, refuse ambiguous/foreign associations or incomplete reads. Purge only this MAC on the discovered AP, then request reconnect under the existing per-MAC lease.
- `ap-ssh.ts`: confirm that forwarding membership is absent before deauth, rather than relying on the stale station flag. Exact WLAN/BSSID and AP identity checks remain required.

Simultaneous discovery reads are coalesced only while in flight; no positive authorization result is retained. Existing session generation checks and per-MAC leases protect new logins from an old expiration. Historical offline sessions do not scan the fleet on every tick.

## Validation

Regression tests were observed failing before the changes. After the patch, 296 tests across 11 suites pass, including reconnect, AP deauth, worker ordering, reset/session management, session boundaries, roaming, CAPPORT, and AP SSH policy. TypeScript `--noEmit --incremental false` passes.

The previous manual reset with DHCP deletion successfully showed Portal, but is not proof that the automatic worker works. The initial automatic simulation failed as described above. Deployment and the next physical test are recorded below after execution.

## Deployment / rollback

Build from the current production image `wifimarketing:ap-confirm-20261106`, replacing only the three source modules and rebuilt Next output. Deployed image: `wifimarketing:expiry-reconnect-v2-20261106` (manifest `sha256:2f9d8ced1c2dd9e5e84cd9fd83db379aa6aa1d881e287dec1b6017f791b80fb6`).

Rollback: set `APP_IMAGE=wifimarketing:ap-confirm-20261106` in `.env`, then run:

```sh
docker compose -f docker-compose.yml -f compose.wifi-domain.yml up -d --no-deps backend frontend
```

No database migration or router/controller configuration change is part of this patch. Do not restore an old active grant to undo a test expiration: a new grant must follow the user's new Portal consent.

DHCP Option 114 advertising remains temporarily disabled after the separate join-time availability incident. Its API and option definition are retained. This patch does not claim to fix all OS popup behavior or forcibly control iPhone Auto-Join.

## Subsequent live observations (Vietnam time)

- The first deployed reconnect change still failed the user's popup test. A diagnostic invocation of the same expiration function identified its 12-second discovery deadline expiring under load. The bounded discovery budget was corrected to 30 seconds, with an additional regression test. Tests now total 296 passing; TypeScript and production build pass. Backend and frontend were recreated with the v2 image; HTTPS Portal returns 200.
- At about 10:31:48 the session reached `revoked` and the AP association uptime reset while DHCP lease `*2567` stayed bound to `.1.51`. The user still reported no automatic Portal. This proves deauth/reassociation alone was insufficient in that observation; it must not be reported as popup success.
- A proposed controlled DHCP refresh was guarded by AP identity/association checks and did not execute: the target association could not be proven at the hinted AP, and a fleet read encountered a host-key mismatch. No lease was deleted in these new tests.
- During the 10:37 connection attempt, Caddy recorded repeated `/api/connect` HTTP 202 responses from `.1.51`. The authentication step was waiting for fresh AP evidence.
- T9 - 903 (`a4:f8:ff:32:b7:db`, `.1.126`) rejected its previously saved SSH pin. The current presented RSA key was independently captured, then explicitly verified through an authenticated management login, exact AP MAC readback, controller device IP/MAC, and MikroTik ARP identity. Only this AP's saved pin was replaced using a compare-and-swap update. The former pin and verification evidence are backed up privately. Runtime pin checks were not disabled.
- After this repair, a normal pinned read succeeded. At 10:44 the user confirmed **connected and redirected**. The new durable session was active, current AP T9 - 903, native grant active, Portal deadline 13:00. The successful connect request took approximately 1.1 seconds. This confirms the reported 92% connection failure was cleared on the tested phone.
- At 10:45:44 a fresh, one-MAC expiration was queued again through the ordinary background worker, keeping DHCP unchanged. The result of this final automatic popup test is recorded separately below; do not confuse connection success with reset-popup success.

Option 114 remains a separate dependency: the API must remain reachable and resolve fresh per-client evidence when controller informs lag. It must not be restored globally merely to mask a reconnect or identity failure. Apple's description of the DHCP/API mechanism: https://developer.apple.com/news/?id=q78sq5rv

Final worker readback at 10:46:04: the tested session was `revoked`, all native grants for the MAC were expired, and DHCP lease `*2567` remained bound. The AP reconnect operation completed around 10:45:59, about 15 seconds after queuing. Pending cache cleanup on other/offline APs remains tracked; it is not reported as complete. Automatic popup behavior is still awaiting the user’s physical result.

## CAPPORT correction and restricted Option 114 pilot

The user confirmed the final DHCP-preserving expiration still did not show Portal. This outcome is **not fixed or verified** by the reconnect patch alone.

A read-only API diagnostic then reproduced `CAPPORT unavailable` at `uniqueCapportStation`: UniFi had removed the station after revocation while MikroTik still had a unique bound lease for the same phone. This prevented the API from communicating the already-known expired state.

`capport.ts` now has a narrowly restricted negative discovery path:

- Source IP must first pass the existing dedicated proxy's sealed transport identity checks. Query-supplied MAC/IP are not used.
- A unique active bound MikroTik lease identifies the MAC. Duplicate, waiting, blocked, mismatched or ambiguous bindings are rejected.
- The server must already have this MAC's expired, non-exempt, non-active session on exactly one currently owned, effective guest campaign with the external Portal configured.
- Any source/MAC station row requiring resolution, any active native grant on the configured sites, any current exemption, changed ledger, wrong campaign or ownership failure prevents this fallback.
- The response can only be `captive: true` and that client's Portal link. It never grants access, returns `captive: false`, reports remaining time, reuses another client's session, or replaces the normal AP verification during login.

The new regression first failed, then passed. Combined validation: **319 tests / 12 suites**, TypeScript check and production build pass. Live diagnostic changed from unavailable to the correct captive response and campaign link in about **1.35 seconds**.

Deployed image: `wifimarketing:expiry-capport-20261106`, manifest `sha256:4c598ed3d3fe68b5511da2e78a6732d21818d465f4020afec377178118756891`. Backend/frontend recreated; HTTPS Portal health check passed. The previous v2 image remains available for application rollback.

At 10:59:08 a **one-client pilot** was enabled on MikroTik:

- Option set `nxb-capport-phone-pilot` contains only `nxb-capport-114`.
- Matcher `nxb-capport-phone-pilot`: server `dhcp-lan`, existing `pool-lan`, code 61 exact Client ID `0x01e2d71ea56095`.
- The existing Option 114 definition points to `https://wifi.nxbctqg.net/api/captive` and is forced when applicable.
- The network-wide DHCP option list remains empty. Option 43's existing UniFi vendor matcher/set is unchanged. The pilot does not advertise Option 114 to every client.

A real DHCP capture and physical iPhone observation are needed to prove receipt and behavior. The user was asked to toggle WiFi once to obtain the newly advertised DHCP setting, without Forget Network; subsequent reset behavior remains a separate test.

Pilot rollback (inspect IDs/names before executing):

```routeros
/ip dhcp-server matcher disable [find where name="nxb-capport-phone-pilot"]
```

After disabling, its matcher and option set can be removed. Restore Option 114's prior force setting from the saved snapshot if removing the pilot entirely. Do not delete Option 43 or change the existing pool, DHCP network, gateway, DNS, bridge or interface configuration as part of rollback.

At 11:01 the running backend's `capport.ts` SHA256 matched the workspace (`838bb95e16497d6d60fc79f0b77980479afb6e50cf0e7da40130d3895f40997a`). The first restricted pilot capture had not yet shown a new DHCP exchange for the target Client ID, and the user had not yet supplied the physical result. **Option 114 receipt, automatic popup after its receipt, and successful reauthentication after the next timed reset are not yet confirmed.** Do not report this pilot as a completed fleet deployment.

For API-only rollback, disable the phone pilot first, set `APP_IMAGE=wifimarketing:expiry-reconnect-v2-20261106`, then recreate only backend/frontend with the Compose command above. This retains the reconnect changes while reverting the negative CAPPORT discovery addition.
