---
id: TASK-13
title: Checkpoint resume loses tile weights
status: Done
assignee: []
created_date: '2026-12-09T23:26:16Z'
updated_date: '2026-12-10T00:15:33Z'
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
- [x] #1 A test resumes a tiled run from a checkpoint taken after at least one tile and compares the final gain map with an uninterrupted run; it fails today if the report is right
- [x] #2 A resumed run produces the same gain map as an uninterrupted run
- [ ] #3 If the report is wrong the task records why and is closed without a code change
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Unit tests pass (npm test) and new or changed behaviour has a test written first
- [x] #2 Type check passes (npm run typecheck)
- [x] #3 Production build succeeds when code or bundling or runtime assets change
- [ ] #4 The nearest browser or integration test passes when browser-visible behaviour changes
- [x] #5 The three agent docs are updated when behaviour or commands or file ownership change
- [ ] #6 New user-visible flows and processing state changes emit diagnostics breadcrumbs with tests asserting them
- [ ] #7 Offline-first is preserved: runtime assets are registered and never fetched ad hoc
<!-- DOD:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The bug was real: checkpoints saved the accumulated gain-map values but not the tile weights, so on resume every tile finished before the checkpoint finalized to 0. Reproduced by src/lib/__tests__/gmnet-checkpoint-resume.test.ts (fails without the fix, passes with it). Fix: the checkpoint store saves and loads the weights alongside the values; a snapshot is accepted only when both lengths match; the checkpoint key moved to gmnet:v2 so older snapshots are never read and expire through the existing 24 hour prune. AC 3 does not apply (the report was right). Not verified: a real IndexedDB reload in a browser (the test uses the store's in-memory fallback) and real model output; no browser test covers checkpointing. DoD 4, 6, 7 not applicable: no browser test exists for this path, no new flow, no runtime assets.
<!-- SECTION:FINAL_SUMMARY:END -->
