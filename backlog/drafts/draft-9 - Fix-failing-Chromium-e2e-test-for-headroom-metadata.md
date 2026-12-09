---
id: DRAFT-9
title: Fix failing Chromium e2e test for headroom metadata
status: Draft
assignee: []
created_date: '2026-12-09T12:01:49Z'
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
- [ ] #1 Root cause is identified and recorded: app output wrong, or test expectation wrong
- [ ] #2 The test passes in Chromium with the output verified independently (e.g. exiftool or the engine's inspect shows the expected headroom metadata)
- [ ] #3 The full serial Chromium e2e run completes with no test skipped because of this failure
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
