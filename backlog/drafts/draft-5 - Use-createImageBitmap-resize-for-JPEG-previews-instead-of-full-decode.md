---
id: DRAFT-5
title: Use createImageBitmap resize for JPEG previews instead of full decode
status: Draft
assignee: []
created_date: '2026-12-09T12:01:36Z'
labels:
  - performance
  - memory
dependencies: []
references:
  - docs/investigations/memory-optimizations.md
priority: medium
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Previews of large JPEGs are made by fully decoding with jpegli and then resizing on a canvas, which on a 35 MP image costs about 364 MB plus 132 MB, and the output preview adds another ~320 MB (peak 598 MB). docs/investigations/memory-optimizations.md Round 9 plans a createImageBitmap resize fast path with jpegli fallback; src has no use of it yet.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Input and output JPEG previews are produced via createImageBitmap with resizeWidth/resizeHeight where supported, without a full-resolution decode
- [ ] #2 If createImageBitmap rejects or is unavailable, preview falls back to the existing jpegli path and still renders
- [ ] #3 EXIF orientation is respected and preview orientation matches the current behaviour
- [ ] #4 Measured peak memory on the 35 MP fixture drops versus baseline, numbers recorded in the investigation doc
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
