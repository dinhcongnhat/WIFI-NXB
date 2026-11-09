# Portal stability — 2026-11-05

## Confirmed findings

- The published meeting CMS places a fixed-height connect button close to its footer. During connection the renderer replaced it with a much taller card; this overlapped the footer/page and allowed `93%` to wrap. Progress now remains inside the original disabled button, using a custom accessible track. The original text keeps its measured footprint.
- Both T11 APs presented changed SSH host keys. All 58 other online APs passed pinned authentication and MAC verification. The two mismatches prevented fresh AP confirmation/reconnect. Current controller IP/MAC, MikroTik ARP, the exact observed new key and authenticated eth0/MCA MAC independently corroborated both identities before application pins were rotated with compare-and-swap. No AP radio/membership settings were written.
- UniFi guest settings enabled arbitrary HTTPS interception (`redirect_https: true`). AP native NAT tables contained port 443 capture rules. The real stbook.vn TLS chain verified successfully outside captive interception. Managed external portal settings now disable `redirect_https` and `redirect_to_https`; the public application remains HTTPS. Five sampled APs, including one T11 AP, were verified to have removed the port 443 capture rules.
- Native callback redirects could continue directly to an external destination after server-side resume. The callback now ends at the portal document; its API still resumes valid consent before showing gates, and client navigation follows AP confirmation. This breaks the server redirect chain before external navigation; it does not grant access without consent.
- Expiry processed historical sessions before current users, and always selected the same first three revoked cache records. Current live due clients now run first in a bounded four-way pool; historical/offline/waiting/cache queues rotate in bounded batches. Per-MAC leases, Reset epoch checks and original deadlines remain intact.
- An offline ledger can outlive its native grant. Fresh native readback now permits idempotent cleanup without redundant revoke only when no current association and no active native grant exist. AP cache and reconnect verification are retained.
- Initial authorization had persisted a native-cap marker before UniFi accepted the command. The marker is now written only after acceptance, using dispatch time, under lease/reset/deadline checks. RPC refusal/timeouts cannot claim a confirmed cap.

- Follow-up tracing at 12:28 Vietnam captured the exact residual reconnect error: `api.err.UnknownStation`. Controller-side station state could disappear before `kick-sta`, while authenticated AP evidence retained the unique unauthorized association. A narrowly scoped fallback now uses the on-device supported `hostapd_cli` deauthentication command for exactly that MAC/VAP, after fresh AP identity, WLAN, control-socket BSSID/SSID and lease checks. Command acceptance still requires physical departure or association-uptime reset. Other controller errors do not trigger this fallback.

- Waiting ledgers with no controller station row previously exited without checking the AP. They now attempt scoped AP recovery in the bounded rotating queue, only after fresh native readback confirms no unknown active grant. Offline observations remain waiting; only verified reconnect becomes revoked. Already-revoked records do not trigger repeated kicks.
- Real targeted validation at 12:38 Vietnam reproduced `api.err.UnknownStation`; the fallback confirmed physical reconnect in 1,620 ms and persisted `revoked`, preserving the original deadline. The returned waiting status reflects remaining AP cache cleanup, not a failed reconnect. No campaign-wide Reset or radio configuration change was performed.

## Current policies and constraints

NXBST-2026 uses the existing work-session policy, 00:59 and 13:00 Asia/Ho_Chi_Minh. WIFI PHÒNG HỌP keeps its existing 240-minute policy. Roaming/repeated clicks do not renew the original deadline. Exemption and manual Reset rules remain unchanged.

BSS Transition, IAPP and 5GHz Roaming Assistant -78dBm were already enabled and were preserved. No RF/channel/power/RSSI or SSID membership changes were made, including both T11 APs. No MikroTik DHCP/PPPoE/bridge/interface/firewall settings were changed. Router access in this task was read-only ARP corroboration.

Auto-Join is an endpoint operating-system preference; this portal cannot force it on. Apple documents how users enable it and how cancelling captive login disassociates the device: [Apple captive WiFi guidance](https://support.apple.com/en-gb/102554). Existing disabled Auto-Join must be enabled on the device. Neither forced Auto-Join nor exact OS popup timing is claimed. Private MAC changes create a new device identity.

The server computes exact policy deadlines, but native UniFi authorization is in whole minutes. Cutoff handling includes the existing five-second worker polling plus controller/AP processing, with native timeout grace below one minute. Four-way foreground execution removes serial fan-out delay; this is not a guarantee of disconnection at the exact millisecond.

## Verification

- Actual published meeting template replay at 320×568 and 390×568: connecting button bounds unchanged, clear footer gap, percentage single-line. Before/after artifacts under `.tmp/portal-layout-evidence/`.
- Built-image browser checks: four passed, covering mobile geometry, pending state and retry after rejection. No live controller mutation by browser tests.
- Related regression tests cover AP movement, expiry, Reset races, queue fairness, native grant acceptance/refusal and delayed persistence. Broader selected suite: 866 passed, seven skipped across 106 files. Eight known unrelated failing/diagnostic files were excluded: monitor-collector, monitor-dashboard-api, monitor-events-window, network-adapters, presets-create, attendance-routes, meeting-template-activation and live-runtime-check. This is not a clean all-repository test claim. Final TypeScript check passed; focused worker test also passed after its ES5-compatible fixture adjustment. Following the final mandatory BSSID guard, 34 SSH/reconnect tests passed again, including one additional missing-BSSID regression.
- Wholly mocked fresh-snapshot replay reconciled 53 expired meeting ledgers without a current association or active native grant; no real client command was issued by the replay.
- After verified T11 pin repair, existing expiry failures dropped from 58 to 2 before the new application code was deployed. This directly supports the SSH trust failure diagnosis. Historical cleanup warnings are reported separately from current-site availability.

## Deployment and rollback

Deployed backend/frontend image: `wifimarketing:portal-stability-20261105-final`, manifest `sha256:066196bbae61ac61552b43ad4c4239ea4a3ee1cfc0ee898dd02191c4ade4f805`. Seven reviewed source hashes match the built image. Only backend/frontend were recreated.

At 12:07 Vietnam time, public production verification passed:

- Existing ordinary live session: portal API 200 bypass in 2,833 ms; original authorization/expiry timestamps unchanged.
- Callback 302 ends at `/portal` in 263 ms; external navigation is performed after the portal API confirms the session.
- A live unconsented non-exempt device received the portal; it remained unauthorized, with no active session created by page loading.
- All four browser tests passed against the public production frontend using mocked API requests, so no live user was authorized/reset by those tests.
- Roaming worker healthy, failed 0. Expiry worker failed 0 with all failure-stage counts 0, compared with 58 initially. Eleven blocked historical/inconsistent records and one historical ownership warning remain visible; the current `default` site is ready, with no portal setup/DNS failures. These warnings were not hidden or deleted.
- Final readback confirms both T11 radio tables/memberships and all WLAN settings unchanged; inventory remains 58/60 U7 LR online. No live campaign-wide Reset was used for testing. A physical phone test is still needed to confirm OS popup/Auto-Join behavior after the fixes.

Three fresh status samples at 12:45 Vietnam recorded zero session-operation failures and zero roaming failures. Eleven blocked historical/inconsistent ledgers remain, so the overall expiry status correctly remains `needs-attention`; these were not deleted or hidden.

Final follow-up deployment at approximately 12:44 Vietnam includes the UnknownStation fallback and AP-only waiting recovery. Public browser tests passed again (4/4); a real existing session bypassed gates with API 200 in 6,417 ms immediately after startup, unchanged authorization/expiry times, and a 191 ms callback ending at the portal document. A live unconsented control still received no Internet grant. This is a measured check, not a claim of instant authorization. Fresh readback confirms T11 radio settings and all WLAN configurations unchanged. The selected suite passed 866 tests with seven skipped; the final extra missing-BSSID regression and 33 related tests passed separately. Full TypeScript passed. A phone walk/Reset test is still needed for endpoint popup and Auto-Join behavior.

Previous image: `wifimarketing:roaming-session-20261104`. Only backend/frontend are recreated. To roll back code, restore that APP_IMAGE in `.env` and recreate those two services with `docker-compose.yml` and `compose.wifi-domain.yml`. No volume removal.

Private controller snapshots, old/new pin values, original guest settings, build/test logs and browser traces are stored under `.tmp/portal-stability-20261105/`. They contain sensitive data and must remain private. The settings rollback consists solely of restoring the two original redirect booleans from `tls-policy-before.json`; public application TLS is independent. Pin rollback uses exact old values from `pin-rotation.json`, and would intentionally restore failed trust until identities are reverified.
