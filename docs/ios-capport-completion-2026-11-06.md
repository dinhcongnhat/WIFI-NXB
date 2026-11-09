# iPhone remains on the Captive Wi-Fi close button after redirect

## Report and live evidence

On 2026-11-06 the user confirmed that, after the one-phone Option 114 pilot and a WiFi reconnect, NXBST-2026 opened Portal. Clicking Connect redirected to **stbook.vn**, but the iPhone Captive Wi-Fi sheet still showed an X rather than the expected completion control. Native iOS window controls cannot be changed by Portal HTML.

The connection should still be assessed using actual Internet access and CAPPORT state; loading a configured destination alone is insufficient evidence of unrestricted Internet.

For `e2:d7:1e:a5:60:95` at `.1.51`, Caddy recorded:

- API discovery at 11:00:14 (HTTP 200), followed by Portal at 11:00:17.
- `/api/connect` succeeded at 11:00:28 in about 1.09 seconds.
- API polls at 11:00:33–34 returned HTTP 200.

The stored session was active, with `authorizedAt=1793937627687`, deadline 13:00 Vietnam time and a current native UniFi grant. It nevertheless retained `authorizationPendingUntil=1793937672687`, approximately 45 seconds after login. `capportState` treats this pending window as captive. Therefore the successful login and the immediate API result disagreed.

A later read-only diagnostic at about 11:03 found no controller station row and correctly failed closed rather than claiming Internet from an unverified active ledger. That later observation must not be used to invent the body of the earlier HTTP 200 responses; the persisted timer and projection logic establish the immediate handoff defect.

## Correction

`src/lib/network/campaign-sessions.ts` now sets `authorizationPendingUntil: 0` when fresh AP confirmation promotes a session to active:

- New ordinary and work sessions.
- Delayed confirmation of an existing pending grant.
- Exempt-device confirmation.
- Background reconciliation of an accepted grant.

A repeated login with a previously active grant repairs legacy pending metadata only after the existing fresh AP/native deadline checks. It neither sends another grant nor extends the deadline. Roaming confirmation already clears this metadata and required no change.

CAPPORT's AP enforcement, native grant, expiry and reset-fence checks remain in place. This patch does not force an iOS icon, fabricate an Internet success, authorize from the API GET, clear DHCP, or reset the test phone.

## Verification

Five regression cases failed before the correction. After the correction, **325 tests across 12 suites pass**, including an integration projection proving that the first CAPPORT poll after confirmed login can immediately report `captive: false`. TypeScript `--noEmit --incremental false` passes. Production image build and deployment are recorded below after execution.

The user was asked to verify another HTTPS site with cellular data disabled. Physical confirmation of the iPhone completion control is separate from automated test success.

### Live deployment and reset observations

Deployed image: `wifimarketing:ios-capport-completion-20261106`, manifest `sha256:7d109b9b70babc45b4127457c0a673f954b36b02749ab10e87c325dddbda6c79`. After a successful phone login, live readback at 11:16 Vietnam time confirmed an active session, `authorizationPendingUntil: 0`, a native grant, AP forwarding, and CAPPORT `captive: false` with 6153 seconds remaining. This verifies authorization signaling, not automatic popup behavior.

The ordinary worker expiry test at 11:11 revoked the target grant but the user reported no popup. Removing only its DHCP lease at 11:14 did not establish automatic recovery: the user reported having to toggle WiFi. Both Auto-Join and Auto-Login were enabled on the phone.

An eight-second one-MAC block/unblock experiment at 11:22 cannot be used to assess popup behavior: the user subsequently clarified that the phone was connected to another WiFi during that test. No global block policy was introduced.

For the repeat, fresh pinned AP readback at 11:28:28 verified the phone on NXBST-2026 at 192.168.1.51. The ordinary worker was queued to expire only this session at 11:28:39, preserving DHCP. A separate watchdog guarded a temporary one-MAC block; block was confirmed at 11:29:46 and unblock was confirmed at 11:29:54. All times are Asia/Ho_Chi_Minh on 2026-11-06. The repeat's user-visible auto-rejoin/popup outcome is pending; server readback alone does not prove it.

## Rollback

Previous image: `wifimarketing:expiry-capport-20261106`.

```sh
# Restore APP_IMAGE=wifimarketing:expiry-capport-20261106 in .env, then:
docker compose -f docker-compose.yml -f compose.wifi-domain.yml up -d --no-deps backend frontend
```

No database migration or router/controller configuration change is required for this correction. The restricted Option 114 pilot remains scoped to the one Client ID; it has not been deployed to all clients.

Apple's CAPPORT description explains the API's role in reporting Internet availability, the Portal URL and remaining session time: https://developer.apple.com/news/?id=q78sq5rv
