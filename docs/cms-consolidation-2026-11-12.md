# CMS consolidation and inline formatting — 2026-11-12

The CMS is now the only template editor. Builder routes, including historical `editor=puck` URLs, open it directly. Pencil/settings actions no longer open an editor chooser. The Puck UI, its stylesheet/components and `@puckeditor/core` dependency were removed. Pure JSON adapters, starter data and renderer compatibility are retained so existing documents remain readable. No saved template is converted or deleted.

## Inspector and editing

Video Gate, attendance and announcement properties are organized into Content, Design and Settings tabs. Appearance uses collapsible sections. Color controls show a compact current-color trigger; the palette is created only after clicking, and closes on outside click or Escape without deselecting the canvas. The page brand palette starts collapsed. The toolbar wraps its device controls onto a second row on narrower desktop screens to keep publishing actions visible.

Configurable titles, descriptions, labels, placeholders and button copy use shared structured text formatting. Click a text field in the inspector, or double-click text on a selected canvas component, then select a range. The floating toolbar and Ctrl/Cmd B/I/U apply bold, italic, underline and selected text color. “Xong” finishes editing. Plain-string fields remain intact, and optional `textFormatting` runs store presentation. Existing history/autosave and cross-device content synchronization include these edits.

Pasted/dropped content is inserted as plain text. The renderer accepts bounded runs matching the plain-string value, whitelists booleans and hex colors, escapes text through React and ignores stale/malformed formatting. It never renders saved HTML. Locked canvas nodes are excluded from text updates. Native attendance input behavior is unchanged outside editing.

## Video sound

The separate sound-toggle button and unused sound-button inspector group are removed. Video Gate attempts playback unmuted at volume 1. If the browser rejects autoplay, an accessible play action appears on the video itself; tapping calls `play()` and unmutes synchronously within the gesture. Native player controls remain available. The editor does not autoplay audio.

Safari/Chrome can require a gesture for audible playback; site JavaScript cannot override that platform policy or device audio settings. References: https://webkit.org/blog/6784/new-video-policies-for-ios/ and https://developer.chrome.com/blog/autoplay . Server-owned advertisement timing, completion proofs and native WiFi authorization were not changed. A frontend countdown race was fixed: if a pending preparation resolves after the final click, navigation now uses its signed read-only handoff too, retaining the final Reset check rather than navigating a newly cached target directly.

## Integration and verification

The working source already contained a multipart media API and tests referencing a missing browser client. Added its bounded two-part client with checksums, bounded retries, abort fencing and ready-only output. Existing UI callers were not switched to this API. An existing permission test also found that JSON lifecycle commands sent as `text/plain` skipped the admin-action guard; the source guard now inspects that JSON without parsing binary multipart bodies. These integration fixes are tested, but this release replaces only the frontend: the existing backend/hardening image and workers remain in service.

Full unit run: 186 files passed, two skipped; 1,800 tests passed and 11 skipped. Final focused tests and browser/build/release results are recorded below after checks finish. Browser fixtures mock template writes and all native grant endpoints; no live template is edited or published by testing.

## Release result

- Final frontend toolbar correction released at 15:43 ICT, image `wifimarketing:cms-focused-toolbar-20261112`, digest `sha256:8645a9ee3e76fdad01f10b6527936ee5bcf931f284d7cfdabc990cae9cf0792e`. Puck package absence verified in both preflight and live containers.
- Backend remains image `sha256:d97a6738cf7ec7ceeef772f6eb25579f8d207d1d00ebe1409725b18289745840`, started `2026-11-11T16:48:30.27243616Z`. No backend, infrastructure or guest-grant restart/reset. No migration.
- Final focused unit run: 29 passed. Typecheck, admin color lint and production build passed. Eight CMS/crop browser scenarios and 17 Portal/countdown regressions passed. Eight final image-preflight and eight public-domain browser scenarios passed with all template writes/native calls mocked. No physical-phone audio/WAN test was performed.
- The running backend accepted a formatted copy of Mẫu 4 through its existing `normalizeDraft` validator. The copy was modified only in memory and was never saved.
- Fresh deployment comparison for Mẫu 4: revision `4751a384-bfdb-4afc-bf98-12e6cc7bead6`, updatedAt `2026-11-12T08:29:48.139Z`, layout SHA256 `200360bcfd0277d9eb34179e13fd3673cba2cdc84f9b48b528c80b7a3c76c58d`: identical immediately before/after release. The published revision had changed externally during the work; no template mutation was initiated by these operations.
- `/wifi` and `/admin/templates` returned HTTP 200. Frontend post-release log contained no fatal startup patterns.
- Rollback retained: `wifimarketing:before-cms-focused-20261112`. Set `FRONTEND_IMAGE` to this tag and recreate only frontend with `--no-deps`; leave the backend pin unchanged.
- Evidence: `outputs/cms-consolidation-2026-11-12-verification.json`; screenshots `outputs/cms-color-on-demand-2026-11-12.png` and `outputs/cms-inspector-settings-2026-11-12.png`. Temporary preflight container removed.

## Follow-up discovery incident

During final verification, the user reported Mẫu 2 showing the Portal recovery screen. This was independently traced to the saved MikroTik default pointing to a switch rather than the DHCP router. The audited application default was restored without restarting backend or changing devices/templates/grants. See `docs/portal-dhcp-source-incident-2026-11-12.md`. The final toolbar geometry regression checks 1024, 1440 and 1920 px, covering a CSS precedence issue found during visual inspection.
