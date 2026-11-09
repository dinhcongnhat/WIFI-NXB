# Missing Portal on join: dual-band reconciliation and arrival timing

All times are Asia/Ho_Chi_Minh (UTC+7), 2026-11-09. Baseline: `wifimarketing:portal93-fleet-20261109`, deployed 10:14.

## Captured failures

| Device | Captured requests and observations |
| --- | --- |
| `06:d2:c9:b7:db:f8` / `192.168.3.141` | Initial `/api/captive` 503 at 11:04:37. Repeated native `/guest/s/default/` → `/guest/s/default` → `/portal` responses through 11:32, with no `/api/portal` or explicit consent request from this IP in the captured window. Bound DHCP lease; Controller and AP identify NXBST-2026. No native grant or session ledger. |
| `12:d5:4e:6b:af:21` / `192.168.3.146` | `/api/captive` 503 at 11:22:41 and 11:23:38; only the first native callback redirect afterwards in this window. Later read-only inspection succeeded with `captive:true`; the device subsequently left radio and Controller lists. A later successful read does not prove that iOS received a successful initial probe. |

At 11:33 the first device was on **HL - T10**, `78:8a:20:f0:e9:0f`, firmware 6.8.2. Both `wifi0ap5` and `wifi1ap6` retained the MAC. Authenticated hostapd status/STA and driver station listings confirmed this overlap. The BSSIDs were distinct (`82:8a:20:f1:e9:0f`, `86:8a:20:f2:e9:0f`), but the physical AP, campaign WLAN and client IP were the same. The production reader threw **Ambiguous live AP association**, preventing a valid CAPPORT response. This is a confirmed failure, not a guessed signal-strength problem.

The second device was later observed on **T2 - 205**, `a4:f8:ff:30:65:dc`, management `.0.36`. **T2 - 204** now appears under that name: `a4:f8:ff:30:62:c1`, `.0.34`, online/pinned with the guest WLAN. The previous inventory's duplicate T2 - 205 naming has changed externally since the 10:14 audit. No device names or RF settings were changed in this investigation.

## Changes

1. Reconcile overlapping bands on a single AP only when every entry maps to the exact same running guest WLAN/SSID, interfaces and valid BSSIDs are distinct, and IP values do not conflict. Different APs, different WLANs, duplicate interfaces/BSSIDs and conflicting IPs remain errors.
2. Authorization still requires MAC membership in the AP's shared guest forwarding set when confirming a grant. A stale authorized flag on one band alone cannot open access. The native guest grant, ledger, consent/gates and reset deadline checks are unchanged.
3. A verified bound DHCP arrival with no conflicting Controller identity but not yet in the AP index is retryable discovery. The initial OS request can wait through a short discovery delay (up to a 10-second retry window) instead of always giving up after roughly half a second. Every attempt rereads identity and reset evidence; no guessed identity, fake success or grant is returned. Ordinary dependency failures retain the previous short retry limit.
4. An old Controller timestamp can be used to locate an AP only after unique bound DHCP identity is established. The exact client must then be independently attested on the pinned AP; a stale Controller row alone is still insufficient. Duplicate IP/MAC, wired or conflicting WLAN identities remain blocked.
5. Reset/reconnect uses the same validated single-AP multiband identity. The latest independently observed band association determines whether a returning device already rejoined after the reset boundary; that new login is not pulsed again. Distinct physical APs remain ambiguous. Fleet fallback counts a valid AP once rather than once per band.
6. During roaming, a timeout/offline state of the old Controller-reported AP no longer blocks CAPPORT if there is a same-WLAN location hint for another AP. The alternative must independently attest the MAC/IP/WLAN and have a saved SSH pin; definite WLAN/identity conflicts still reject.
7. Keep both native HTTP interception and HTTPS CAPPORT. Preserve current RF/power/Minimum RSSI, DHCP settings and established Internet sessions.

The network can require portal consent before granting Internet. A successful standards response supplies the OS with a sign-in URL; a production server cannot guarantee that every handset will display its UI in every user/network state. See [Apple's captive-network guidance](https://developer.apple.com/news/?id=q78sq5rv) and [Android's captive portal API behavior](https://developer.android.com/about/versions/11/features/captive-portal). Android may prompt through its sign-in notification. Removing HTTPS from the CAPPORT API would violate the intended protocol, so HTTPS was retained.

## Verification

Tests first reproduced the dual-band error, a four-second discovery delay incorrectly returning 503, and rejection of a stale Controller timestamp despite fresh AP/DHCP evidence. All three now pass. Conflict cases still reject. The broader regression run passed **805 tests across 64 files**; TypeScript checking passed.

Before rollout, a read-only run of the fixed reader against **the actual 192.168.3.141 client** successfully returned `captive:true` and its current HL-T10 Portal URL, whereas the baseline reader threw the dual-band error. No consent or native grant was created by this diagnostic. The `.3.146` client was offline during the later check, so its physical popup cannot be claimed tested.

## Deployment and production checks

The dual-band/reset changes first started at **11:49:46** (`wifimarketing:portal-radio-20261109`). The final build including fallback from an unavailable historical AP started at **12:01:21**: **`wifimarketing:portal-radio-roam-20261109`**, manifest **`sha256:7968c7215f9e6a9d43abe0eba25820ea983fa984aa4bb13c8b0aa74945782c25`**. Both production builds completed successfully. All seven changed source/test SHA-256 hashes match the final deployed image; TypeScript checking and the final 805-test run passed.

Only APP_IMAGE was changed in `.env`. No RF, Minimum RSSI, channel, DHCP or site-wide reset policy was changed.

- At **12:02**, the deployed roaming worker read **72 guest APs**, with zero observer or operation failures. The prewarm worker read 72 APs, zero AP/operation failures, zero remaining work in that sample.
- Through the real frontend/backend HTTP route, freshly attested unconfirmed clients **192.168.3.129 on HL - T10** and **192.168.2.47 on T7 - 701** received HTTP 200, `captive:true` and their current AP Portal URL (3,297 ms / 667 ms). No native grants were created by these read-only tests.
- Two existing active clients returned HTTP 200 `captive:false` with their current AP URLs, decreasing remaining deadlines and no-store response headers (3,363 ms / 955 ms in the final sample).
- Public HTTPS Portal returned 200; a malformed connection token returned 400 and a recovery URL without granting access.
- The first post-restart sample included temporary CAPPORT 503/SSH read failures. The subsequent sample recovered, and the final 12:02 sample above is the basis for the stated healthy AP status; the failed first sample was retained as evidence.
- One additional AP, **T12 - Phòng Thể Thao**, `70:a7:41:e8:a1:6d` / `192.168.2.15`, came online during this work. Initial inventory had no saved SSH identity. The authenticated check later found an existing pin already present, verified the actual AP MAC and Controller inform endpoint, and did not replace that pin. During initialization a snapshot lacked complete radio data; later raw AP data and the workers confirmed normal guest VAP discovery. The fleet increased from 71 to 72 guest APs. No AP radio restart or firmware upgrade was performed.
- Reset worker operation failures remained zero. Its **11 pre-existing blocked historical WLAN/scope records** still make its overall status `needs-attention`; these records were preserved and the worker was not falsely labelled wholly healthy.

### Targeted handset reprobe and acceptance limit

At **11:50:21**, only `06:d2:c9:b7:db:f8` / `192.168.3.141` was temporarily blocked for 10 seconds and released/verified at **11:50:31** using the existing durable one-MAC pulse recovery. It had moved to **HL - T9** by then. The operation held the MAC lease and required a unique bound DHCP lease, an owned active guest WLAN/campaign, fresh pinned AP identity, absence from the forwarding allow-set, and no active native grant/active ledger. It created no Internet grant and did not reset other clients.

After this reprobe the photographed MACs were absent from subsequent Controller/AP location evidence. The recorded checks therefore do not establish that their OS popup appeared or their sign-in completed. The pre-rollout fixed reader did validate the actual dual-band failure on `.3.141`; final production tests validate other associated clients on the same legacy AP and elsewhere. Handset acceptance remains pending the user's reconnect test. No claim of mandatory OS UI display or a packet-perfect physical survey is made.

## Rollback

Restore `APP_IMAGE=wifimarketing:portal93-fleet-20261109` and recreate backend/frontend with `docker compose up -d --no-deps --no-build backend frontend`. No AP/RF configuration rollback is needed. Private evidence and the pre-change source/env snapshots are under `.tmp/portal-discovery-20261109-1131/`; credentials and raw AP dumps are excluded from this report.
