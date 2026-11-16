# Portal video and connection latency — 2026-11-11

## Diagnosis

The live Mẫu 4 document was inspected read-only. Its uploaded 720×1280 H.264 clip was 6,581,286 bytes for 10.027 seconds and contained almost 1 MB of MP4 padding before the first media packet. Access logs included video transfers exceeding 14 seconds. Server status requests were usually fast (median 28 ms in the diagnostic window), while native authorization had occasional multi-second tails. A faster animation cannot remove a native authorization delay.

The inline connection bar used a literal 45% width. An immediate-ready POST did not advertise the read-only attempt URL, so a later click could repeat the admission path. Auto video lacked a definite rendered height inside the designed frame. Public freeform rendering also retained editor workspace below deleted components and enlarged desktop designs beyond their authored dimensions.

## Changes

- Immutable viewing renditions and posters for the current uploaded clip and the two bundled NXB videos. Source uploads and saved template URLs remain intact. The current Mẫu 4 clip is now 1,226,553 bytes (81.36% reduction), 540×960 H.264/yuv420p, with AAC audio and MP4 `faststart`. Same-origin range delivery remains supported. The bundled landscape clip is reduced from 5,486,923 to 3,916,327 bytes; the portrait clip from 11,796,624 to 5,490,520 bytes. Static renditions have an immutable one-year cache policy.
- Existing unknown video URLs retain their original source. This release does not add automatic transcoding for future uploads. Renditions were generated offline using FFmpeg, CRF 27, maximum bitrate 1400k, two encoding threads, stripped metadata and `-movflags +faststart`; original assets were retained.
- Definite auto-video frame height, poster before playback and an explicit play fallback when autoplay is blocked. Public freeform sections fit visible content, cap scale at one and center the authored canvas. Editor workspace and database layout are unchanged.
- Background countdown preparation does not pause the advertisement. The initial final-connect implementation also suspended the video transport; a follow-up removed that behavior so the video keeps its source and playback while authorization is pending.
- Inline estimated progress starts at 88%, follows accepted/resolving/granting/confirming stages up to 98%, and reaches 99% only after server-confirmed readiness. Navigation has no added animation delay.
- Additive `X-Portal-Status-Url` header on ready responses lets countdown preparation retain a signed, read-only final handoff even when the first POST is already ready. Status polling never grants again. Final navigation still checks source/session and Reset epoch. Existing ad verification, terms, phone, attendance and native grant workers are preserved.

## Verification

- Full unit suite: 172 files passed, two skipped; 1,623 tests passed, 11 skipped. Final focused verification after asset mappings: 13 tests passed. Typecheck passed; admin color lint: zero violations.
- Browser suite: 21 scenarios passed for countdown/preparation, legacy/no-JS, native-pending states, transport failure/retry, Reset fencing and responsive video geometry. Responsive fixtures explicitly return the requested device variant.
- Published Mẫu 4 document replayed with mocked network authorization at 320, 393, 820 and 1920 px. Screenshots in `outputs/portal-video-*-2026-11-11.png`. Browser checks cannot prove WAN reachability for a physical guest device; production native authorization confirmation remains required.
- Core backend worker/policy source hashes were compared with the running image before release. No changes to those operations are required for this fix.

## Release

Image: `wifimarketing:portal-video-fast-20261111`. Separate frontend/backend image pins support independent rollback. Deployment evidence and live-template pre/post comparison are recorded after preflight. No migrations, template writes, AP/controller resets or guest revocations are part of this release.

### Deployment result

- Released frontend and backend at approximately 09:27 ICT. Both run image `sha256:8ab42be92b08b1fa8f2739778adcdf599c28796411616ac9beb5cc4e80e0d3fb`.
- Immediately before backend replacement: zero pending/unexpired attempts, zero active leases. No infrastructure containers were recreated. After release, valid ready attempts increased from 122 to 125 in the observation window; this is aggregate server evidence, not a physical WAN speed test.
- `/wifi` and `/admin/templates`: HTTP 200. Public optimized video: HTTP 206, correct 1,226,553-byte total and immutable cache headers. Unsigned status lookup: HTTP 403.
- Production preflight: four browser scenarios passed. Same four passed on the public domain with all authorization requests mocked. Actual published Mẫu 4 geometry also passed across all four device widths.
- Mẫu 4 updatedAt `2026-11-11T00:42:46.313Z`, published revision `00d096b7-60f9-46f1-992c-d010cc1aadf0`, draft JSON SHA256 `93ba82439b245ade10a3b32d3bf4b9c6c0543f5a90e0aab4854936b530c9726d`: identical before/after. No template writes or migrations.
- Rollback images retained: `wifimarketing:before-portal-video-frontend-20261111` and `wifimarketing:before-portal-video-backend-20261111`. Set the corresponding `FRONTEND_IMAGE` / `BACKEND_IMAGE` pin and recreate only that application service with `--no-deps`.
- Temporary preflight container and owned development server stopped. Machine-readable evidence: `outputs/portal-video-latency-2026-11-11-verification.json`.

### Video playback follow-up

- User reported the video going black after tapping Connect. The running frontend called `suspendPortalVideos()` immediately on click. That helper paused each video, removed its `src`, and called `load()`, which left the frame black while AP authorization was pending.
- Removed only that suspend/restore path from the production `PortalRenderer`. The video now continues playing during the authorization wait and stops naturally when the configured destination navigation begins. Redirect URL, campaign selection, backend, and 14:00 reset policy were left unchanged.
- Built `wifimarketing:reset1400-video-flow-20261111` from the currently running `reset1400-final` image and deployed it to the frontend service only. Backend remains on `wifimarketing:reset1400-final-20261111`; that image is the immediate frontend rollback target.
- Verification: Next production build and TypeScript checks passed; source in the running frontend no longer references `suspendPortalVideos`; local and public `/portal` and the optimized video asset both returned HTTP 200. Physical handset playback still needs the user's next Connect attempt to confirm the reported screen behavior.
