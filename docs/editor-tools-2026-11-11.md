# Dual editors and visual editing tools

Template pencil actions and the template settings page open an accessible native dialog offering CMS đơn giản (`editor=legacy`) and Puck Studio (`editor=puck`). Both use the existing authenticated draft/publish APIs and canonical V2 JSON.

Puck now provides zone-aware move up/down, duplicate, lock/unlock and delete actions, canvas resize handles with keyboard adjustments, geometry/rotation and grid placement, fuller section layout/background/border controls and contextual typography controls. Resize commits once per completed pointer gesture. Reordering a section releases historic fixed grid placement; property edits and untouched roundtrips retain it. Background previews now use the Portal renderer, including focal points and overlays.

Both editors offer non-destructive image/video crop, pan and zoom with reset/cancel/apply. Native crop fields survive save/reload and device variants stay independent. Video frames honor resized heights. Decorative aspect-ratio badges are removed from video and video-gate rendering; ratio settings remain in the inspector.

Freeform documents stay available in CMS đơn giản. Puck offers an explicit, undoable draft conversion of the active device to responsive flow, preserving media/content and sorting by original position. Opening an editor never converts or publishes a template automatically.

Verification: 1,615 unit tests passed, 11 skipped; typecheck and production build are required before release. Seven browser editor scenarios and ten Portal connection scenarios passed with external/API mutations mocked. Browser screenshots showed no JavaScript errors and no intercepted API writes during the visual-only inspection. Only frontend is released; no controller/router operations, backend restart, template writes or migrations are performed by this work.

Rollback tag: `wifimarketing:before-editor-tools-20261111`. Release tag: `wifimarketing:editor-tools-20261111`.

## Using the tools

1. Click the pencil on a template card, or “Mở thiết kế” in template settings, then choose an editor.
2. In Puck, select a block. The contextual toolbar moves, duplicates, locks or deletes it; the blue bottom-right handle resizes it. Arrow keys on the focused handle adjust one pixel, Shift adjusts ten.
3. For an image/video, use “Nội dung → Cắt & căn khung”. Choose contain/cover, drag to pan or use the numeric position inputs, then zoom. Cancel makes no change; Apply stores only presentation settings. The original upload remains intact.
4. Use “Thiết kế” for size, rotation, grid placement, typography, borders and spacing. Section fields control padding, alignment, columns and backgrounds. Device composition and crop stay independent.
5. Save a draft and preview before publishing. Existing live snapshots remain unchanged until an explicit publish action.

## Release evidence

- Full final unit suite: 171 files passed, 2 skipped; 1,615 tests passed, 11 skipped. Typecheck, color lint (zero violations), diff check and production build passed.
- Seven editor E2E scenarios and ten Portal connection scenarios passed. The release image was additionally run on isolated port 3103 and inspected with mocked API responses before replacing production frontend.
- Production visual smoke on `https://wifi.nxbctqg.net`: editor chooser and crop dialog opened, zero JavaScript errors, zero intercepted API writes. Portal and templates HTTP endpoints both returned 200.
- Frontend release image: `sha256:87edb3ae1626a4d9eaaa905d36d26fef618642bfdcff86c6480e1e70ad1a9eed`. Backend remained `sha256:5ee1b5a5f18a11da9812fec47fd1762ae314f7f936c2122225e94186544eaed6`.
- Live Mẫu 4 revision before/after deployment: `00d096b7-60f9-46f1-992c-d010cc1aadf0`; updatedAt `2026-11-11T00:42:46.313Z`; layout SHA-256 `93ba82439b245ade10a3b32d3bf4b9c6c0543f5a90e0aab4854936b530c9726d`. The predeployment and postdeployment JSON evidence matched byte-for-byte. No template writes were issued by this work.
- Compose supports a separate `FRONTEND_IMAGE`; `.env` pins this release for frontend. The backend image selection remains unchanged. The isolated preflight container and local development server were stopped; rollback image was retained.
