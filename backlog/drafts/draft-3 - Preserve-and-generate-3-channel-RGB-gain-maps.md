---
id: DRAFT-3
title: Preserve and generate 3-channel (RGB) gain maps
status: Draft
assignee: []
created_date: '2026-12-09T12:01:35Z'
labels:
  - engine
  - feature
dependencies: []
references:
  - src/lib/processing-core.ts
priority: low
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Input UltraHDR gain maps with three channels are read (metadata is expanded across RGB), but when encoding output the app collapses any non-monochrome gain map to a single channel and rewrites the metadata to single-channel (processing-core.ts, 'Normalizing gain-map payload to single-channel'). Colour information in RGB gain maps is therefore lost, and GMNet-generated maps are single-channel too. Determine whether the engine's encoder can write 3-channel gain maps with valid XMP and, if so, keep them.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Converting or re-encoding an input with a 3-channel gain map yields an output whose gain map is still 3-channel with per-channel metadata
- [ ] #2 Output opens as UltraHDR in the reference decoder and inspect reports per-channel gain min/max and headroom
- [ ] #3 Rotation of a 3-channel gain map keeps channels and metadata consistent
- [ ] #4 If the engine cannot encode 3-channel maps, the finding is recorded and the single-channel fallback is documented as intentional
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
