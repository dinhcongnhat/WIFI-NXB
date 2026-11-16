# Puck Template Builder — implementation plan

Updated: 2026-11-10. Status: implementation in progress.

## Binding requirements and compatibility

The user's latest ten requirements govern implementation. In particular, backend advertising completion checks remain mandatory before UniFi authorization. This supersedes the earlier proposal to authorize during an unfinished Video Gate. During that wait only safe preparation is permitted. Existing login, roles, APIs, Prisma database, published snapshots, native guest deadlines and connected clients must be preserved. Do not automatically republish existing templates or change router/controller configuration.

The existing branch contains substantial prior work. Work in place on `feat/builder-screens-attendance`, preserve all previous changes, do not commit unrelated work. `PLAN.MD` contains the earlier design discussion; this file records the executable phases and rulings.

## Phase 1 — architecture and foundations

- Inventory Next.js frontend/backend split, role enforcement, template routes, Prisma Template/TemplateRevision storage, V2 document renderer and UniFi durable grant flow; record findings in docs.
- Install pinned MIT `@puckeditor/core` compatible with React 19. Keep editor imports exclusively under the admin dynamic-import boundary.
- Keep TemplateDocumentV2 canonical. Implement a lossless Puck projection/adapter with stable IDs, nested sections, media, device variants, gate controllers and unknown legacy properties preserved. Freeform documents retain their existing editor and renderer as an explicit compatibility mode.

## Phase 2 — visual builder and components

- Replace the default builder surface with a professional Puck shell: component drawer, central canvas, contextual property inspector, Mobile/Tablet/Desktop viewports, preview, undo/redo, autosave, manual save, clone, publish and revision restore through existing authenticated APIs.
- Include Logo, Heading, Text, Image, Video, Container, Grid, Spacer, Button, background image/video and gradient, Advertisement Video, Countdown Timer, Progress Bar, WiFi Connect Button and Terms & Conditions.
- Centralize component defaults, field groups, color pickers, typography, layout, backgrounds and restrained animation settings; share presentation with the public renderer without importing the editor there.
- Keep functional WiFi elements bound to the existing authentication pipeline; arbitrary links never authorize WiFi. Preserve the full legacy CMS behind a visible compatibility action.

## Phase 3 — portal presets

- Ship at least ten distinct mobile-first V2 presets, with Mobile/Tablet/Desktop layouts and meaningful Vietnamese content. Presets are selectable drafts, never automatic changes to published customer templates.
- Use publisher-specific themes and local NXB assets throughout; generic industry themes were replaced following the 2026-11-11 design correction.

## Phase 4 — advertisement verification and preparation

- Strengthen server-owned ad start/completion proof scoped to the signed current portal session and revision; reject forged early completion before the published wait has elapsed.
- Prepare safely while the video is displayed, complete the ad once eligible, and share connection work with the final button without a second advertisement countdown.
- Keep attendance, phone/terms requirements, source binding, Reset epoch and expiry checks. Recheck server eligibility at the authorization write boundary.
- Editor and simulation never issue real ad or connection mutations.

## Phase 5 — verification and staged release

- Test adapter round trips, legacy preservation, component validation/rendering, ten valid presets, draft conflicts, revisions, ad bypass attempts, shared connection attempts and mobile layout.
- Run typecheck, color lint, relevant/full unit suites, production build and Playwright flows against mocked external services. Audit public route bundles for Puck/editor leakage.
- Inspect screenshots at mobile and desktop widths. Build a versioned image and release only application services after checks pass; preserve infrastructure services and active grants. Record evidence and rollback image.

## Progress

- [x] Plan recorded before source implementation.
- [ ] Architecture report and baseline checks.
- [ ] Puck dependency, adapter and component registry.
- [ ] Builder integration and persistence/preview/history/clone.
- [ ] Ten presets.
- [ ] Server ad verification and connection preparation.
- [ ] Tests, visual checks, production build and staged deployment.

## 2026-11-11 — publisher preset correction

- Replace generic industry starter content with ten publisher-specific identities. The five additional gallery designs must feature actual local NXB logo, book covers and event photography, with distinct editorial compositions.
- Keep starter IDs compatible, all saved documents untouched, and live Mẫu 4 unchanged. No DB writes, migrations, controller operations or backend restart.
- Generate thumbnails from the real renderer with local media only. Check 320px/mobile/desktop, publication validation, editing fidelity and frontend production build before replacing frontend only.

## 2026-11-11 — complete editing workflow

- Preserve both editors; add an accessible editor-choice dialog to template edit actions, with explicit `editor=legacy` and `editor=puck` routes.
- Diagnose and fix Puck reorder against explicit grid placement, media dimensions and nested slot editing. Add precise arrangement, sizing, grid/rotation controls and contextual move/duplicate/delete/lock tools.
- Add non-destructive visual crop/pan/zoom with cancel/reset/apply for images and video in both editors. Persist native JSON properties and keep editor previews aligned with Portal rendering.
- Remove overlaid aspect labels from video rendering while retaining ratio settings in the inspector.
- Verify save/reload, undo/redo, drag/reorder, crop, editor choice, both editor paths and public rendering using mocked draft fixtures. Deploy frontend only; do not write to Mẫu 4 or touch controllers/active grants.

### Editing workflow release result

- [x] Dual-editor choice from both template list and settings.
- [x] Contextual arrange/duplicate/lock/delete, resize gestures, geometry/grid properties, consistent Portal backgrounds, non-destructive image/video crop in both editors and video badge removal.
- [x] 1,615 unit tests, 17 browser scenarios, typecheck, zero color violations, production image preflight and frontend-only release.
- [x] Live Mẫu 4 pre/post deployment hash and revision match; backend image unchanged; no template/controller writes.

## 2026-11-11 — video Portal latency and layout remediation

- Preserve live Mẫu 4 JSON/revision and active guests. Diagnose using read-only layout inspection, range/media measurements and aggregate backend timing records.
- Fix fixed 45% inline feedback with responsive estimated stages; retain server confirmation and Reset fencing before redirect. Reuse in-flight/ready preparation rather than repeating authorization.
- Constrain native auto-ratio video to its designed frame; prevent intrinsic video height from spilling into adjacent blocks and collapse stale freeform canvas tail in public/simulated Portal rendering while retaining editor workspace.
- Reduce video transfer/decode cost using separate optimized public renditions and lightweight posters, leaving source uploads and template data intact. Prioritize connection transport over media playback once the user clicks.
- Reproduce with the published Mẫu 4 document in browser mocks at iPhone/tablet/desktop widths and throttled video/network, assert countdown preparation, one admission, prompt final handoff, Reset rejection and stable geometry. Run appropriate unit/E2E/typecheck/build, preflight and compare live template hashes. An additive backend handoff header is required for immediate-ready attempts; release the backend only after pending native attempts drain, retain durable attempt state, and issue no router/controller mutations.

### Video Portal release result

- [x] Native auto video constrained to authored geometry; public canvas tail removed and desktop upscaling capped. Source media and live Mẫu 4 JSON preserved.
- [x] Current uploaded clip reduced 6.58 MB → 1.23 MB; two bundled clips optimized; posters, faststart and immutable range delivery verified.
- [x] Fixed 45% feedback replaced with staged estimates; video transport released on click; ready attempts use signed read-only handoff without repeat admission. Reset and ad conditions retained.
- [x] 1,623 unit tests passed, typecheck passed, zero color violations; 21 browser scenarios, four corrected responsive reruns, four production preflight and four public-domain mocked scenarios passed.
- [x] Frontend/backend image `wifimarketing:portal-video-fast-20261111` deployed after zero pending attempts/leases; rollback images retained. Live Mẫu 4 hash/revision/updatedAt identical. No migrations, AP/router/controller resets or guest revocations. Details: `docs/portal-video-latency-2026-11-11.md`.

## 2026-11-12 — retire Puck; consolidate the CMS

1. Remove the Puck editor entry points, chooser and package first. Retain the pure JSON compatibility helpers and render support so previously saved designs/presets remain readable. Existing builder URLs open the CMS directly.
2. Reorganize the inspector into Content, Design and Settings with progressive disclosure. Color palettes open only on demand; preserve every existing setting.
3. Introduce safe structured inline text formatting, shared between inspector and canvas, for titles/descriptions and all configurable video/attendance/announcement copy. Preserve plain-string fields and use bounded, validated text runs rather than stored HTML. Support selection, bold/italic/underline, colors, undo/redo and save/reload; locked nodes stay protected.
4. Remove the separate video sound toggle. Attempt audible playback by default, use a tap on the video when platform autoplay policy requires interaction, and retain server-owned ad verification. Do not claim to bypass iOS/Android autoplay restrictions.
5. Verify unit/security tests, selection-formatting browser flows, responsive inspector and video playback rejection/retry. Build and deploy application frontend only after checks. Preserve published Mẫu 4 data, active guest grants, current backend/hardening changes and infrastructure.

### CMS consolidation release result

- [x] Puck UI, chooser and dependency removed; one CMS editor, with legacy JSON/render compatibility retained.
- [x] Content/Design/Settings inspector, color palettes only on click, collapsed page palette and responsive desktop toolbar.
- [x] Shared safe inline selection formatting for text, Video Gate, attendance labels/placeholders/buttons and announcement; persistence/reload and device-content synchronization verified.
- [x] Separate sound toggle removed; audible playback attempted first, with in-video gesture fallback for platform policy. Server ad checks preserved.
- [x] Pending countdown completion now uses signed read-only final handoff, covering the Reset race found in Portal regression testing.
- [x] 1,800 unit tests, 29 final focused tests, typecheck, zero color violations, production build, eight final CMS/crop scenarios and 17 Portal regressions passed. Eight final preflight and eight public-domain mocked scenarios passed.
- [x] Frontend-only final deployment `wifimarketing:cms-focused-toolbar-20261112`; backend image/start time unchanged. Fresh Mẫu 4 snapshot matches before/after deployment. No template writes/migrations/native resets. See `docs/cms-consolidation-2026-11-12.md`.

## 2026-11-12 — Mẫu 2 discovery incident

1. Correlate the recovery screen with access logs and read-only source validation. Confirm the saved default MikroTik points to SWITCH T2 (192.168.0.5), whose DHCP REST read fails, while ROUTER 1 (192.168.0.2) returns the configured dhcp-lan leases.
2. Restore the application default MikroTik to the verified DHCP router in an audited, compare-and-set transaction. Change no device configuration, grants or template content. Preserve source-binding enforcement.
3. Verify fresh DHCP identity checks (valid and mismatched MAC), observe real Portal requests after correction, and record limitations. Finish the tested frontend toolbar-only release separately; keep backend and infrastructure running.

### Discovery incident result

- [x] Confirmed source lookup failure before template loading, HTTP 503; default changed to SWITCH T2 at 14:33 ICT in existing audit history.
- [x] Audited transaction restored ROUTER 1 as application default; no router/controller/AP commands, backend restart, grants reset or template writes.
- [x] Three fresh valid DHCP source checks passed; wrong MAC rejected for each. 67 source/CAPPORT/connection regression tests passed.
- [x] Two real private WiFi clients subsequently completed discovery, grant readiness and redirect; user confirmed Internet access restored.
