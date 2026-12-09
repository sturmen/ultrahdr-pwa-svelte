---
id: DRAFT-1
title: Per-image rotation control
status: Draft
assignee: []
created_date: '2026-12-09T12:01:35Z'
labels:
  - feature
  - ui
dependencies: []
references:
  - docs/design/README.md
priority: medium
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Rotation is a single global value applied to every queued file, so photos that need different rotations cannot be fixed in one batch. Each queued image should carry its own rotation, chosen while that image is selected in the editor.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Rotating the selected image changes only that image's preview and output; other queued images keep their own rotation
- [ ] #2 Each image's rotation survives switching selection and a page reload with the queue restored
- [ ] #3 Converting a batch applies each image's own rotation, verified with at least two images rotated differently
- [ ] #4 Rotation defaults to 0 for newly added images and the Adjust control shows the selected image's current value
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
