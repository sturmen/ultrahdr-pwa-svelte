---
id: DRAFT-11
title: Verify the redesigned UI in Firefox, WebKit, iPhone Safari and on a foldable
status: Draft
assignee: []
created_date: '2026-12-09T12:01:49Z'
labels:
  - ui
  - testing
dependencies: []
references:
  - docs/design/README.md
priority: medium
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The redesign has been checked only in Chromium. Layout modes for compact, half-open and unfolded states depend on viewport segments and browser-specific behaviour that Chromium emulation may not reproduce.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Playwright Firefox and WebKit projects run the UI tests and pass, or each remaining difference is fixed or documented
- [ ] #2 The app is exercised on a real iPhone in Safari (queue, adjust sheet, settings, convert, save) and findings are fixed
- [ ] #3 The app is exercised on a real foldable or a browser exposing real viewport segments; the fold and half-open layouts match the design mocks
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
