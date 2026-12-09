---
id: DRAFT-4
title: Evaluate WebNN execution provider for GMNet inference
status: Draft
assignee: []
created_date: '2026-12-09T12:01:36Z'
labels:
  - research
  - performance
dependencies: []
priority: low
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
GMNet gain-map inference currently runs on WebGPU (with WASM/WebGL fallbacks) through ONNX Runtime Web. WebNN may be faster or lighter on memory on supporting browsers and NPUs. Decide with measurements rather than guesses.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 GMNet runs end to end through the WebNN provider in at least one supporting browser, or the blocker is documented
- [ ] #2 Latency and peak memory for WebNN and WebGPU are measured on the same image and device, with the numbers recorded in docs
- [ ] #3 Output gain map is compared against the WebGPU result with a stated tolerance
- [ ] #4 A go/no-go decision with reasoning is recorded; the app default is unchanged unless go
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
