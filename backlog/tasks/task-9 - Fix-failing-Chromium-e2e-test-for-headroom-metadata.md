---
id: TASK-9
title: Fix failing Chromium e2e test for headroom metadata
status: Done
assignee: []
created_date: '2026-12-09T12:01:49Z'
updated_date: '2026-12-09T13:55:14Z'
labels:
  - bug
  - testing
dependencies: []
priority: high
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A Chromium end-to-end test for headroom metadata fails with 'Failed to find hdrgm:HDRCapacityMax in output gain map XMP'. It fails before and after the UI redesign, and because the run is serial it aborts the remaining tests. It is unknown whether the app's output lacks the metadata or the test expects the wrong key or location.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Root cause is identified and recorded: app output wrong, or test expectation wrong
- [x] #2 The test passes in Chromium with the output verified independently (e.g. exiftool or the engine's inspect shows the expected headroom metadata)
- [x] #3 The full serial Chromium e2e run completes with no test skipped because of this failure
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Unit tests pass (npm test) and new or changed behaviour has a test written first
- [x] #2 Type check passes (npm run typecheck)
- [x] #3 Production build succeeds when code or bundling or runtime assets change
- [x] #4 The nearest browser or integration test passes when browser-visible behaviour changes
- [ ] #5 The three agent docs are updated when behaviour or commands or file ownership change
- [ ] #6 New user-visible flows and processing state changes emit diagnostics breadcrumbs with tests asserting them
- [ ] #7 Offline-first is preserved: runtime assets are registered and never fetched ad hoc
<!-- DOD:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Root cause: the test was wrong, the app output is right. Output written by the current engine carries gain-map metadata only as ISO 21496-1 (APP2 urn:iso:std:iso:ts:21496:-1), with no hdrgm XMP, so the test's search for hdrgm:HDRCapacityMax found nothing. Decoding the ISO block by hand for fixtures/test_hdr_heif_gainmap.HEIC gives alternate headroom log2 1.515625 = 2.859227 linear, equal to the input's HDRGainMapHeadroom. The test now reads headroom through tests/e2e/gain-map-headroom.ts (ISO 21496-1 first, hdrgm XMP as fallback), with unit tests. Full serial Chromium run: 47 passed, 2 skipped (both unrelated, pre-existing), 0 failed. On branch ui-redesign (commit 107c5075), not yet on main. DoD items 5 to 7 not applicable: test-only change, no behaviour, docs or runtime assets touched.
<!-- SECTION:FINAL_SUMMARY:END -->
