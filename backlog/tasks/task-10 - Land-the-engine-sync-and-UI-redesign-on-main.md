---
id: TASK-10
title: Land the engine sync and UI redesign on main
status: Done
assignee: []
created_date: '2026-12-09T12:01:49Z'
updated_date: '2026-12-09T13:57:02Z'
labels:
  - release
  - ui
dependencies: []
priority: high
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Branches sync-library (8 commits, engine sync) and ui-redesign (11 commits on top, finished UI redesign) are local and unmerged, and local main is 7 commits ahead of origin. Several redesign choices are still open owner decisions and must be recorded before merging.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The design checklist in docs/design/README.md is ticked to match those decisions and the implementation
- [x] #2 Both branches are merged into main with linear history (rebase and fast-forward, no merge commits)
- [x] #3 Owner decisions are recorded in docs/design/README.md: image fit vs crop, half-open rule, Pause/Resume placement, Settings button placement (Quality is decided: four buttons)
- [x] #4 Type check, unit suite, production build and Chromium e2e all pass on the merge result
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Unit tests pass (npm test) and new or changed behaviour has a test written first
- [x] #2 Type check passes (npm run typecheck)
- [x] #3 Production build succeeds when code or bundling or runtime assets change
- [x] #4 The nearest browser or integration test passes when browser-visible behaviour changes
- [x] #5 The three agent docs are updated when behaviour or commands or file ownership change
- [ ] #6 New user-visible flows and processing state changes emit diagnostics breadcrumbs with tests asserting them
- [ ] #7 Offline-first is preserved: runtime assets are registered and never fetched ad hoc
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decided by the owner 2026-12-09: Quality is four buttons; the image is fitted whole; Pause/Resume stays next to Cancel. Coordinator calls, open to reversal: half-open applies on vertical segments OR folded posture (hinge direction alone picks the layout); Settings stays in the header in every layout. Known flaw to fix before landing: the divider line spans the whole image area, so with a fitted photo it runs into the bars and over the caption; it should stop at the photo's edges.

Divider flaw fixed on ui-redesign (627c6488): the line, handle and drag range are confined to the fitted photo.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Engine sync (library rebuilt at 5837965; HEIC/HEIF decoded in the engine; libheif-js removed) and the preview-first UI redesign are on main with linear history. Design and decisions: docs/design/README.md (all 13 screens ticked). Checks on the result: type check clean, 967 unit tests pass, production app build succeeds; the full serial Chromium run (47 passed, 2 skipped, 0 failed) was run before the final rebase, which added only backlog files. Not verified: Firefox, WebKit, iPhone Safari, real foldables (TASK-11). DoD 6 and 7: breadcrumbs and offline asset registration were not separately audited for the redesign.
<!-- SECTION:FINAL_SUMMARY:END -->
