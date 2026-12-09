---
id: DRAFT-10
title: Land the engine sync and UI redesign on main
status: Draft
assignee: []
created_date: '2026-12-09T12:01:49Z'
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
- [ ] #1 Owner decisions are recorded in docs/design/README.md: quality control style, image fit vs crop, half-open rule, Pause/Resume placement, Settings button placement
- [ ] #2 The design checklist in docs/design/README.md is ticked to match those decisions and the implementation
- [ ] #3 Lint, type check, unit suite and Chromium e2e all pass on the merge result
- [ ] #4 Both branches are merged into main with linear history (rebase and fast-forward, no merge commits)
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
