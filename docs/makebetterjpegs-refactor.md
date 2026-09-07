# makebetterjpegs dependency refactor

Branch: `codex/makebetterjpegs-refactor`.

Objective: replace duplicated codecs and image/container processing with the
local `../makebetterjpegs` Rust engine, preserving functionality and prioritizing
peak runtime memory. Keep the offline PWA, queue recovery, diagnostics, and real
GMNet inference as host responsibilities.

## Progress

- [x] Read both processing architectures and establish the baseline.
- [x] Add a reproducible local dependency build and offline WASM loader.
- [ ] Replace compatible raster/JPEG and compressed UltraHDR operations.
- [ ] Remove superseded implementations and dependencies.
- [ ] Verify real fixture output, memory ownership, offline loading, full tests,
      type checking, build, and browser integration.

## Baseline

`npm test`: 129 files passed, 1 failed; 785 tests passed, 1 failed, 1 skipped.
The failure is the fixture directory's exact inventory: three pre-existing,
untracked Sigma JPEG fixtures are present. `AGENTS.md` also has pre-existing
user changes.

## Compatibility boundaries discovered

- The engine's default WASM converter uses a deterministic gain-map generator.
  It cannot replace real GMNet inference.
- Its browser gain-map converter re-encodes an untouched SDR JPEG, derives
  headroom from model qmax instead of the app's explicit boost, and lacks the
  app's persisted tile checkpoints and backend validation/retry behavior.
- WASM decoded-raster inputs accept RGBA8 only. The app's packed PQ/HLG and
  half-float HDR intent must retain their precision and low-memory layout.
- The engine disables its lossless JPEG rotation wrapper on wasm32.
- Several useful codec/container operations are crate-private. A small,
  tracked WASM binding overlay can expose these without copying their logic or
  changing the sibling checkout. Build outputs belong in this repo's cache.

Replacement decisions will be backed by failing regression tests, then real
codec checks. Do not substitute the high-level converter where it violates
these contracts merely to delete more lines.

## Dependency and loader checkpoint

- `@makebetterjpegs/engine` is a local npm dependency built from the sibling
  Rust checkout with its locked Cargo dependencies. `engine/bindings.rs` is
  appended as a WASM binding module in a disposable build copy, leaving the
  sibling checkout untouched.
- Release WASM: 2,997,756 bytes. Build metadata records the upstream revision
  and binary SHA-256. Both bindings and WASM are in the canonical offline
  asset inventory and affect the app asset version.
- The loader retains compiled code, not a linear heap. Each codec operation
  receives a fresh instance so high-water allocations can be collected when
  the operation ends. Tests assert independent memories, offline cache
  fallback, retry after load failure, and failure/release breadcrumbs.
- Real WASM tests check bounded row encoding and decoded pixel equality after
  component preservation. Metadata permits the dependency serializer's
  sub-microstop rounding. Large pixel equality checks use hashes to avoid
  assertion-library heap expansion.
- Validation: full suite 793 passed, 1 skipped; app build passed. The existing
  typecheck command referenced an undeclared `svelte-check`; it is now an
  explicit dev dependency so validation works without an implicit download.
- Concurrent user deletions of AGENTS/CLAUDE/GEMINI, agent docs, and the agent
  doc test are separate from this refactor and are excluded from its commits.

## JPEG and raster checkpoint

- Replaced the 590-line JPEGli loader/heap adapter with the engine's bounded
  row encoder and shared raster decoder. Only 16 input rows cross into WASM
  at a time; the old adapter copied the entire RGBA input into its retained heap.
- Kept full chroma resolution at quality 90+, quality clamping/defaults,
  progress observer isolation, grayscale gain maps, and ICC profile bytes.
- PNG and TIFF decoding now share the engine, replacing the PNG channel
  expansion code and UTIF adapter. Output wrappers reuse the returned buffer.
- Real codec regressions replace tests that only mocked the former native ABI.
  They cover channel/alpha layouts, TIFF shape/color, malformed input, JPEG
  determinism, quality boundaries, progress, metadata, and heap release.
- Validation: 800 tests passed, 1 skipped; TypeScript/Svelte checks clean;
  production build passed. Real JPEG fixture determinism integration passed.

## Ultra HDR container checkpoint

- Compressed assembly, structural probing, and primary/gain-map extraction
  now use makebetterjpegs. The full preserved-JPEG processing path passes on
  a real fixture without loading the native HDR runtime.
- Retained the existing GContainer/legacy marker fallback: upstream requires
  MPF and cannot replace those compatibility paths without losing inputs.
- Real progressive-JPEG tests reproduced upstream truncation after the first
  scan. `engine/progressive-primary.patch` fixes the staged build copy using
  the dependency's primary-bounds parser; the sibling checkout stays unchanged.
  The patch is explicit and fails to apply when upstream changes incompatibly.
- Adapter tests check decoded pixel identity, linear/log2 metadata conversion,
  invalid metadata, EXIF retention/stripping/orientation, and heap release.
- Startup warmup compiles the shared engine only. The retained packed HDR
  encoder is initialized when an HDR-intent file actually needs it.
