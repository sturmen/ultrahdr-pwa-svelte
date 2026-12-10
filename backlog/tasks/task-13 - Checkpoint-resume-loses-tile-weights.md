---
id: TASK-13
title: Checkpoint resume loses tile weights
status: To Do
assignee: []
created_date: '2026-12-09T23:26:16Z'
labels:
  - bug
  - gmnet
dependencies: []
priority: medium
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Reported while changing gain-map generation (2026-12-09), not yet reproduced: when a checkpointed GMNet run is resumed, the accumulated gain-map values (accumIngm in src/lib/gmnet-session.ts) are restored but the matching accumulated tile weights are not, so tiles processed before the checkpoint would finalize to 0 and the resumed image would get a wrong gain map in those areas. Checkpointing exists so long conversions survive a tab reload on memory-limited devices.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A test resumes a tiled run from a checkpoint taken after at least one tile and compares the final gain map with an uninterrupted run; it fails today if the report is right
- [ ] #2 A resumed run produces the same gain map as an uninterrupted run
- [ ] #3 If the report is wrong the task records why and is closed without a code change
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
