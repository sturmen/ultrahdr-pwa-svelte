---
id: DRAFT-6
title: >-
  Make MobileSafari module-worker double evaluation reproducible and worker
  listener idempotent
status: Draft
assignee: []
created_date: '2026-12-09T12:01:36Z'
labels:
  - bug
  - ios
dependencies: []
references:
  - docs/investigations/mobile-safari-worker-module-reevaluation.md
priority: low
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
On MobileSafari the processing module worker's module graph is evaluated twice in one worker scope, so each message reaches two listeners; a product-side duplicate-job guard hides this but wastes startup work. docs/investigations/mobile-safari-worker-module-reevaluation.md recommends a minimal standalone repro, a WebKit bug if it holds, and idempotent listener registration. The WebKit bug is filed by the owner, not by an agent.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A minimal standalone module-worker page (one worker construction, no app code) is committed or documented and tested on MobileSafari, with the result recorded
- [ ] #2 If it reproduces, a WebKit bug report draft with the three observations (one construction, same-scope double evaluation, dual listener delivery) is ready for the owner to file
- [ ] #3 processing-worker.ts registers its message listener at most once per worker scope, verified by a unit test that evaluates the module twice and sees one handler run per message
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
