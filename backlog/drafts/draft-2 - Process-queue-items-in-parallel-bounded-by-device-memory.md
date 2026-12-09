---
id: DRAFT-2
title: Process queue items in parallel, bounded by device memory
status: Draft
assignee: []
created_date: '2026-12-09T12:01:35Z'
labels:
  - performance
  - feature
dependencies: []
references:
  - docs/investigations/memory-optimizations.md
priority: low
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Queued images are converted one at a time, so large batches on capable desktops take longer than necessary. Allow several items to convert concurrently, with the limit derived from available device memory, since each conversion peaks at hundreds of MB. iOS and low-memory devices must stay at one item at a time to avoid tab kills.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Concurrency limit is computed from device memory and platform; iOS and low-memory devices always get 1
- [ ] #2 On a high-memory desktop a batch of 4 or more images converts with more than one item in flight, shown by overlapping converting states
- [ ] #3 Peak memory with the chosen limit stays below the tab limit in a measured run, recorded in the task notes
- [ ] #4 Cancelling, pausing and failures in one item do not affect other in-flight items; per-item progress remains correct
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
