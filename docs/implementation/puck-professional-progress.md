# Puck Professional Studio — implementation ledger

Scope: approved 2026-11-12 plan in conversation. Keep Puck 0.24.0, preserve drafts/revisions, freeform gestures, shared content/local layout, all screens, chunk upload and independent normalization worker.

## Tasks
- [ ] Geometry, freeform adapter and render parity
- [ ] Canvas gestures, selection and layer commands
- [ ] Device shell and Studio workspace
- [ ] Cross-device content/structure and all-screen editing
- [ ] Multipart uploads, worker and shared upload UI
- [ ] Regression, browser verification, operational documentation and review

## Integration contracts
- Canvas and media share only MediaUploadField public props. Media implementer owns media services/routes/components, Prisma additions, Docker worker, api-access JSON guard.
- Root owns template-document, Puck components/adapter, renderer, device-sync and studio tests.
- Ruling: work in the existing feature checkout — the source being upgraded includes uncommitted/untracked Puck work; a clean checkout would omit it. No staging, commits, or destructive resets.
- Ruling: preserve pinned Puck; introduce optional V2 fields only, no mass conversion.

## Review
Pending.
