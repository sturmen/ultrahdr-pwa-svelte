---
id: DRAFT-7
title: Evaluate engine-side HDR HEIC to UltraHDR conversion
status: Draft
assignee: []
created_date: '2026-12-09T12:01:49Z'
labels:
  - engine
  - memory
  - research
dependencies: []
priority: medium
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
For HDR HEIC input the engine decodes the image, the app copies the full 16-bit RGBA frame into JavaScript (about 768 MB for 12000x8000; see src/lib/heif-decode.ts on branch sync-library) and builds the UltraHDR itself. The library can convert HDR HEIF to UltraHDR entirely inside the wasm module, which could remove that copy. Compare both paths and switch if the engine path is equal or better.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 For each heic-real fixture, output from both paths is compared: is_ultrahdr, headroom metadata and visual parity (side-by-side render), with results recorded in docs
- [ ] #2 Peak memory of both paths is measured on a large HDR HEIC and recorded
- [ ] #3 If the engine path is equal or better, the app uses it for HDR HEIC and the JS full-frame copy is removed; otherwise the reasons are recorded and nothing changes
- [ ] #4 Existing HEIC unit and e2e tests pass after any switch
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Unit tests pass (npm test) and new or changed behaviour has a test written first
- [ ] #2 Type check passes (npm run typecheck)
- [ ] #3 Production build succeeds when code or bundling or runtime assets change
- [ ] #4 The nearest browser or integration test passes when browser-visible behaviour changes
- [ ] #5 The three agent docs are updated when behaviour or commands or file ownership change
- [ ] #6 New user-visible flows and processing state changes emit diagnostics breadcrumbs with tests asserting them
- [ ] #7 Offline-first is preserved: runtime assets are registered and never fetched ad hoc
<!-- DOD:END -->
