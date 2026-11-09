# WiFi roaming and session continuity — 2026-11-04

## Scope

Preserve an ordinary authenticated MAC session when a client moves between APs on the same managed campaign WLAN. Keep its original authorization time, expiry and manual/work-session Reset rules. Do not modify either T11 meeting AP, shared WLAN settings, or MikroTik PPPoE/interfaces/bridge/DHCP/firewall.

The controller snapshot contained 60 U7 LR APs, 58 online. T4-406 (`a4:f8:ff:30:64:a4`) and T7-704 (`a4:f8:ff:32:bd:2a`) were offline. Their existing saved settings remain in place.

## Findings and changes

The durable session ledger was already scoped to connection/site/MAC rather than AP. However, the portal only automatically resumed permanent exemptions; ordinary unexpired sessions were not resumed until another explicit connect. A controller inform could also retain the previous AP and cause the new AP callback to be rejected.

Added resume-only continuation before portal rendering and in the UniFi callback. A background worker inspects live clients two seconds after each completed tick, with a bounded queue and no overlapping ticks. It restores existing consent on the current AP; it never creates consent, a permanent MAC exemption, or a later session deadline.

Continuation requires the same connection, site, campaign, managed open WLAN, SSID and MAC, an active unexpired successful session, and current association evidence. A stale controller AP can only be overridden by an authenticated, pinned SSH snapshot from the requested AP, joined to the configured guest WLAN by BSSID. Wired stations, another WLAN/campaign, pending first consent, expired sessions and Reset records do not qualify.

All resume operations use the existing per-MAC lease. Reset epoch and deadline are checked before/after grant and after the final save. A racing Reset queues revocation and sends native unauthorize. Native grant minutes are recalculated immediately before the controller call, after pending intent persistence. An accepted grant is confirmed on the AP before a success redirect. An ambiguous timeout remains pending with bounded retries; it does not become a confirmed native cap. Neither `authorizedAt` nor `expiresAt` is renewed by roaming.

## RF configuration

See [RF audit](rf-audit-2026-11-04.md) for measurements and their limits. Stronger observed managed neighbor pairs already had separate occupied channels; broad channel churn was not supported by the measurements.

Final configuration change: T3-303 (`a4:f8:ff:30:67:2f`) keeps 5 GHz channel 161, power 18 dBm and minimum RSSI -80 dBm; width changed from 40 to 20 MHz. Pinned SSH readback verified live channel 161 / 20 MHz and matching controller/AP configuration version.

A targeted channel-149 trial on T2-203 did not reach the live driver, which remained on 44 despite saved configuration. With zero live clients, one targeted reprovision was attempted. The trial was then rolled back: saved configuration and live radio both verified on channel 44 / 20 MHz. This is not reported as a successful channel-149 deployment. Firmware logging on that AP warrants further investigation before another channel change; no firmware update/reboot was performed.

Final snapshot comparison shows only T3-303 radio settings differ from the original snapshot. Both T11 radio tables and WLAN overrides, and all shared WLAN settings, are unchanged. Normal APs retain 5 GHz 20 MHz / 18 dBm / hard minimum RSSI -80 dBm; existing BSS Transition, IAPP and Roaming Assistant -78 dBm remain enabled. T11 retains its existing exceptions.

Six AP SSH trust pins had become stale. Each replacement was corroborated against controller identity, MikroTik ARP, authenticated AP MAC and the independently observed exact key hash, then persisted with compare-and-swap. No arbitrary SSH key acceptance was introduced. Private old/new pin snapshots permit rollback.

MikroTik read-only checks found active PPPoE/default routing, functioning DHCP, no observed FCS errors, low CPU use and 5/5 replies to 1.1.1.1 without loss. No router configuration was changed.

## Verification

- Focused regression suite: 216 tests across nine files, including AP change, stale controller evidence, unchanged expiry, pending grants, missing/wrong WLAN, expiry, work-session boundaries, Reset races, delayed persistence and per-site queue fairness.
- TypeScript check and production image build passed.
- Broader pre-final run: 853 passed, seven skipped, three failed, with five previously known failing files excluded. The two deterministic failures in attendance routes and meeting-template activation were reproduced against extracted pre-change production sources. The existing live-runtime diagnostic exceeded its five-second timeout. This is not a clean whole-repository test run.
- Deployed backend/frontend image: `wifimarketing:roaming-session-20261104`, manifest `sha256:be26ef6940bb85ddef4a942c27b4cb0631651f9ccb3dcbd9df3619a546fd4bf6`. Seven reviewed source hashes match the image. Only these two application containers were recreated; controller/database/proxy were left running.
- At 17:21 UTC, a live unexpired ordinary session returned portal API 200 with `bypass: true` in 2,348 ms, and UniFi callback 302 to the configured `https://stbook.vn/` in 2,536 ms. Both original authorization and expiry timestamps were unchanged. No live client was reset for this check.
- Public portal API, portal page and `/admin` return HTTP 200. New roaming worker reports healthy, failed 0. Final controller inventory remains 58 online / two offline, and final snapshot still shows only T3-303 radio settings changed.
- Existing housekeeping warnings remain: the expiry worker reports failed 57 / blocked 11 / waiting 29, and ownership reconciliation reports one out-of-scope historical ownership record while `default` is ready. Snapshot classification shows 57 expired active records for `WIFI PHÒNG HỌP`, already present before this change. This task does not clear them or claim that the entire session-maintenance subsystem is healthy. T11 remains excluded as requested. The new roaming reconciler is independent of that cleanup queue.

## Limits and walk test

Server/controller checks do not measure handoff latency or prove every room has adequate coverage. A phone/laptop walk test from T10 to T1 and between adjacent rooms remains necessary. Keep the same SSID and MAC, confirm the associated AP changes, access an external site before the original expiry, then verify manual Reset and expiry still require fresh consent.

AP selection is ultimately made by the client. Roaming assistance and power/channel planning encourage a better AP; they cannot guarantee the geometrically nearest AP or force a cross-SSID handoff. See [Ubiquiti Minimum RSSI](https://help.ui.com/hc/en-us/articles/221321728-Understanding-and-Implementing-Minimum-RSSI) and [Apple roaming behavior](https://support.apple.com/guide/deployment/wi-fi-roaming-support-dep98f116c0f/web). A device that changes its private MAC is treated as a new device.

## Rollback

Previous application image: `wifimarketing:ssid-auto-domain-20261103`. Restore `APP_IMAGE` in `.env`, then recreate only backend/frontend using `docker-compose.yml` and `compose.wifi-domain.yml`. Do not remove volumes or recreate the controller/database.

To undo RF tuning, restore only T3-303's 5 GHz width to 40 MHz from the private pre-change radio snapshot under the controller lease; preserve every other field. T2-203 is already restored. Private snapshots, pin rotations and logs are under `.tmp/roaming-20261104/` with restricted permissions; they contain sensitive controller data and are not image inputs or public artifacts.


Follow-up production audit and fixes on 2026-11-05: [Portal stability](portal-stability-2026-11-05.md).
