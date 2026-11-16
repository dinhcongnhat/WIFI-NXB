# Server verification for Portal advertisement gates

Implemented as part of the Puck Builder upgrade on 2026-11-10. This document describes source changes and isolated verification, not a production rollout.

## Enforced Video Gate

`POST /api/video-start` accepts the existing signed `portalSessionId` and matching MAC. It resolves the current published runtime, device and visible Video Gate before recording a server timestamp in Redis. An NX write preserves the first deadline across repeated starts and React StrictMode. The key hashes the signed context, which already binds the revision, device and Reset epoch. The published `skipAfter` value determines the wait; request bodies cannot shorten it. Missing or malformed durations use the existing five-second default. Legacy elements and legacy child props are supported.

Preparation during the Video Gate validates context and starts the server wait. It does not contact UniFi or admit a native grant. `POST /api/video-complete` writes a versioned verified watched proof only after the server wait has elapsed. An early request receives HTTP 409 and `remainingMs`. A completion request from an older already-open Portal page starts the missing wait and returns 409, permitting a subsequent retry without bypassing the ad. Invalid or changed signed contexts fail closed.

The client waits for server preparation before enabling its countdown and retries preparation failures. Completing the Video Gate updates shared renderer state; the connect button does not impose a second ad countdown. Existing attendance, phone and confirmation UI still apply. The connection API retains its published-video guard. The durable worker checks the watched proof at job validation and again in its native-write callback. The shared `authorizeUnifiPortal` boundary also checks the current signed policy and verified proof immediately before the native RPC for every caller, including synchronous `/api/connect` and legacy `/api/login`. Existing lease/source callbacks are chained, and AP-only roaming remains allowed only after policy equivalence is verified. Watched proofs now use `video:verified-v2:`; historical `video:` markers minted before duration verification are ignored for subsequent grants, without revoking current native access.

This proves a server-observed minimum elapsed wait followed by completion of the current signed gate. It does not prove that a human watched the video, that audio played, or that playback was uninterrupted; these are outside the existing `skipAfter` contract.

## Existing connect-button countdown

The connect-button countdown remains a UI waiting feature. It retains the previously implemented background connection behavior when there is no enforced Video Gate. It is not an independently server-enforced advertisement gate. Authors who require an enforceable ad wait must enable Video Gate. With Video Gate enabled, no native connection begins until valid video completion has been recorded.

No database schema migration, published template rewrite, controller/router configuration change, or action against an existing connected client is part of these changes.

## Verification

The focused regression command below passed **145 tests across 10 files** after the final common native-write boundary and versioned proof fixes. Its log is `/tmp/puck-ad-final-focused.log`. The separate 81-test security run also passed. The earlier isolated full-suite run passed **1,568 tests**, with **11 skipped**, across **167 passing files** and **2 skipped files** (66.63 seconds). Its log is `/tmp/puck-ad-full-unit.log`; this is a source snapshot during the Builder upgrade, so final overall verification must be rerun if further code changes are made.

Tests exercise server deadlines, duplicate starts, early completion rejection, signed-scope isolation, current published duration including legacy child props, mutation-free edit/simulation, renderer countdown reuse, and loss of watched proof between durable admission and the native write boundary. Existing connection, attendance, Video Gate renderer and durable-attempt regressions are included.

Run without live configuration or external network:

```bash
docker run --rm --network none --entrypoint node \
  -v /home/nxb/wifimarketing/src:/app/src:ro \
  -v /home/nxb/wifimarketing/tests:/app/tests:ro \
  wifimarketing:connect-countdown-20261110 \
  node_modules/vitest/vitest.mjs run \
  tests/video-ad-verification.test.ts tests/video-ad-renderer.test.ts \
  tests/video-proof-version.test.ts \
  tests/attendance-routes.test.ts tests/renderer-runtime.test.ts \
  tests/portal-grant-worker.test.ts tests/portal-grant-attempts.test.ts \
  tests/campaign-hotspot-portal.test.ts tests/cms-gates-renderer.test.ts \
  tests/connect-button.test.ts --maxWorkers=2 --silent
```

The test command mounts only source and tests, without `.env`, and uses mocks for persistence/network. No synthetic live guest grant was issued. Browser-level coverage and final application build are recorded by the overall Builder verification separately.
