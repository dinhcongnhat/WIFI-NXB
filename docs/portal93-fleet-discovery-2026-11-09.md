# Portal 93%: discovery independent of delayed Controller station lists

All times below are Asia/Ho_Chi_Minh (UTC+7), 2026-11-09.

## Confirmed evidence

The current production image before this change was `wifimarketing:portal93-roam-20261109` (deployed at 08:48).

| Client | DHCP IP | Captured evidence |
| --- | --- | --- |
| `0a:21:e7:bd:7c:63` | `192.168.3.92` | 09:25–09:26 repeated `/api/connect` 202, `association / no-live-radio`, requested historical HL-T4, Controller reported no client. Controller later recorded arrival at **T4 - 404** at 09:26:42 and departure at 09:27:40. |
| `02:3e:ec:80:50:38` | `192.168.3.50` | Valid bound DHCP identity; Controller recorded T4 - 404 arrival 09:27:04, departure 09:27:07. No HTTP request from this IP found in the captured proxy window. |
| `d2:8d:77:df:b8:94` | `192.168.3.121` | 09:27:19 CAPPORT 503; following HTTP guest callback redirected to `/portal`. No subsequent `/api/portal` found in this window. No historical session. |

All three photographed clients were absent from the Controller and inspected AP radio snapshots during the later audit. Their symptoms cannot be called physically retested. The DHCP pairs match the photos; the /22 masks and gateway are correct.

The 93% page is a pending association/authorization state, not evidence that Internet was already granted. The previous AP-follow fix could follow a Controller-reported destination, but still had no location when that Controller omitted the client entirely. CAPPORT's negative discovery fallback could put a historical ledger AP into the URL. The next consent request then probed that old AP repeatedly. A new MAC without a ledger could receive CAPPORT 503 instead.

T4 - 404 is `a4:f8:ff:30:67:e0`, management IP `192.168.0.52`. HL - T4 is `a4:f8:ff:32:d0:e9`, `.0.55`. Both online and pinned. Controller naming has **no T2 - 204**; it has T2 - 202, T2 - 203, two devices named T2 - 205, and HL - T2. Do not assume which physical device serves room 204 or rename either duplicate without inventory evidence. The change applies to all guest APs regardless of their names.

## Change

- Reuse the existing bounded, pinned SSH fleet observer; publish all guest MAC/AP/WLAN location hints, including MACs beyond its 12-station control audit limit. No new fleet-wide SSH loop.
- The hint index is scoped by saved connection and site, expires in 60 seconds, is size bounded, and deliberately strips IP, authorization and consent fields. Index failures do not abort the existing roaming worker.
- A consent request can use these locations in addition to its popup AP and Controller AP. Every candidate must independently attest the exact MAC, WLAN/SSID, running radio, hostapd association and forwarding set. Hints do not authorize clients.
- CAPPORT can identify an arrival absent from Controller station lists using a unique bound router lease plus freshly attested AP evidence. It returns the current AP URL even for a new MAC without a ledger. Existing session, reset fence, campaign ownership and native expiry checks still determine captive versus uncaptive.
- When a Controller AP is stale and its radio no longer contains the client, CAPPORT follows the freshly verified destination instead.
- Existing explicit consent, AP-scoped attendance/gates, reset boundaries and grant deadlines remain enforced. No grant from a CAPPORT GET, no grant based on a hint alone, and no session renewal by the observer.
- Preserve HTTP discovery plus HTTPS CAPPORT. No DHCP lease deletion, RF/power adjustment, SSID restart, forced disconnect or blanket Internet grant in this rollout.

## Verification

Regression fixtures first reproduced historical-AP/new-MAC discovery failure and missing fleet hint publication. New regression cases cover a Controller-hidden arrival completing explicit consent on its actual AP, stale popup/Controller AP, wrong IP/WLAN, missing pin, absent radio, ambiguous scopes, index expiry and unavailable Redis. Existing reset, native expiry, gate and roaming tests are retained.

At **10:09:18**, a read-only run of the new observer read **71 guest APs with zero failures**, observed 85 independently verified stations and published 91 location hints across 33 APs with station entries. Three hint entries had no matching Controller client. Two had a freshly verified usable IP and the new CAPPORT evidence reader successfully reconciled their current active sessions without changing their grants. This validates the real missing-Controller discovery path; it is not a claim that either photographed failed iPhone has reconnected successfully.

Final verification: **791 tests across 64 files passed**, host `tsc --noEmit` passed, and the production Next.js build completed successfully. All 11 changed source/test file SHA-256 hashes match the built image.

## Production rollout and post-deploy checks

Backend and frontend started the new image at **10:14:08**: `wifimarketing:portal93-fleet-20261109`, manifest `sha256:b9c0d0651ccd7cd813590e863cf415095cffdb9884c15d3757ad8d04e5b58966`. Only `APP_IMAGE` was changed in `.env`. No AP mutation or forced client disconnect was performed.

- Public HTTPS `/portal`: HTTP 200. A malformed signed connection token: HTTP 400 with a recovery URL, no grant.
- At 10:14:28 and 10:14:48 the production roaming worker was healthy: 71 observer reads, zero observer failures and zero operation failures. Location hints were populated and refreshed (95 entries, ages approximately 9–20 seconds across these samples).
- Two active clients tested through the real frontend/backend `/api/captive` route returned HTTP 200 `application/captive+json`, `captive:false`, correct AP URL, decreasing seconds remaining, and private/no-store headers (approximately 0.6–0.8 seconds per request).
- At **10:15:43**, two clients absent from the Controller list were freshly verified on their APs and checked through the actual production HTTP route: **192.168.3.127** returned **200 `captive:true`** with its current AP URL in **760 ms**; **192.168.2.182** returned **200 `captive:false`**, current AP URL and remaining native/session deadline in **704 ms**. These read-only requests created no grants. This exercises both the unconfirmed-arrival and existing-active-session paths in the deployed build.
- A real connection request in the post-deploy application log completed `authorized` in 1,179 ms.
- Reset worker operation failures remained zero. Its existing 11 blocked historical records still require attention: they refer to old WLAN/scope data, as observed before this rollout; they are not evidence that every worker is healthy. Those ledgers were preserved.
- Prewarm continued reading 71 APs with zero AP/operation failures. Its rotating warming queue is normal ongoing work.

The three photographed devices were still offline during the captured audit. Reconnecting them, including room T4 - 404 and the physical room T2 - 204, remains the user acceptance check. Do not claim that every phone or OS popup has been physically verified.

## Rollback

Prior image: `wifimarketing:portal93-roam-20261109`. Restore only `APP_IMAGE`, then recreate backend/frontend with `docker compose up -d --no-deps --no-build backend frontend`. Location hints expire automatically; no AP configuration rollback is needed. Private evidence and the pre-rollout source/env snapshot are in `.tmp/portal93-fleet-20261109/` with restricted permissions; credentials are excluded from this report.
