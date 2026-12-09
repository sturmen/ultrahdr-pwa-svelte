---
id: DRAFT-1
title: Per-image settings with global defaults
status: Draft
assignee: []
created_date: '2026-12-09T13:20:32Z'
labels:
  - ui
  - settings
dependencies: []
priority: high
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Owner rule (2026-12-09): Settings holds the defaults. When an image is processed, the defaults in force are written into that image as its own settings, and the user can then override any setting for that one image, for example when a single image is problematic. Today Quality, HDR strength and Rotation are single global values applied to every queued file, and changing one marks processed images as outdated. This replaces TASK-1 (per-image rotation), which covers one of these settings. Device-level settings (inference backend, checkpointing, keep screen awake) stay global only.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each processed image stores the output settings it was converted with: Quality, HDR strength, Rotation, Strip EXIF metadata and Discard existing gain maps
- [ ] #2 Adjust shows and edits the selected image's own settings; changing one reconverts only that image and leaves the defaults and every other image unchanged
- [ ] #3 Changing a default in Settings affects images processed afterwards and does not mark already processed images as outdated
- [ ] #4 Reset in Adjust returns the selected image to the current defaults
- [ ] #5 An image's settings survive selection changes, layout changes and a page reload with the queue restored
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
