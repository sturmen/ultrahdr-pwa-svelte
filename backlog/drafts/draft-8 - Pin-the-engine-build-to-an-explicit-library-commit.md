---
id: DRAFT-8
title: Pin the engine build to an explicit library commit
status: Draft
assignee: []
created_date: '2026-12-09T12:01:49Z'
labels:
  - engine
  - build
dependencies: []
priority: medium
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
npm run build:engine builds from whichever branch the sibling ../makebetterjpegs checkout happens to be on and records that in engine/pkg/build.json, so the same app commit can ship different engines. The build must be reproducible from a declared library revision.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The engine build takes an explicit library commit (tracked in the repo or passed as an argument)
- [ ] #2 The build fails with a clear message when the sibling checkout's HEAD does not match the requested commit or has uncommitted changes
- [ ] #3 engine/pkg/build.json records the exact commit hash that was built
- [ ] #4 Docs describe how to bump the pinned commit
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
