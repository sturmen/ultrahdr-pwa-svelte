# UI design: preview-first layouts (web app)

Target design for the redesign, and the checklist for tracking how much of it is built. Shared with the other app: the same layouts, wording and states.

## Format

- `mocks/*.html`: one standalone HTML file per screen. Plain HTML and CSS, no scripts, no external assets. Open in any browser at the frame size given below.
- `renders/*.png`: each mock rendered at its frame size (2x), for viewing without a browser.
- `implementation/*.png`: the built app at the same sizes, for comparison.
- This file: the rules the mocks follow, and progress.

## Principles

- **Preview-first.** The image, with a draggable SDR/HDR divider, is the centre of every layout. The queue and adjustments arrange around it.
- **Three parts everywhere:** image, queue, adjustments. Layouts differ only in where the parts sit.
- **The layout follows the window, not the device.** It re-flows live while resizing, rotating or folding. Selection, divider position and scroll position survive every switch.
- **Hinge rule.** When a hinge splits the window, the image takes one side and everything touchable takes the other. Nothing crosses the hinge. Hinge direction alone picks side-by-side or stacked.
- **Defaults and per-image settings.** Settings holds the defaults. When an image is processed, the defaults in force are written into that image as its own settings. Adjust edits the selected image's settings only, so one problem image can be overridden without touching the rest. Changing a default later affects images processed after that, not ones already processed.
- **Minimal copy.** Labels and states only.

## Look

The mocks show the web app's **actual look**: dark neutral ground
(`#111214`), surfaces `#1c1d21`, text `#f2f2f2`, secondary text `#b4b6bb`,
one amber accent `#ffb224` with dark text on it. Type is Inter.

## When each layout applies

| Layout | Applies when |
|---|---|
| Compact | Viewport narrower than 600 px |
| Unfolded | Two horizontal viewport segments (vertical hinge): Galaxy Z Fold8, iPhone Duo |
| Half-open | Two vertical viewport segments, or the device posture is folded |
| Medium | 600 to 1000 px without a hinge |
| Expanded | 1000 px and wider |

Use CSS viewport segments and the device-posture media feature where the
browser supports them, and fall back to the width rules where it does not.

The 600 and 1000 thresholds are starting points, not measured against real content.

## Open points

- The Adjust sheet shows stand-in sliders (HDR strength, Rotation). Which settings are per-image and which are global is not decided.
- The settings list is the Apple app's. The web app's may differ.
- iPhone Duo point dimensions are derived from published pixels, not Apple documentation.

## Implementation notes

Screenshots of the built app at each mock size are in `implementation/`, named like the mocks. They were taken with Playwright Chromium at 2x; hinge sizes use an emulated display feature (16 px mask at the mock's segment size) and, for the horizontal hinge, the folded posture.

### Layout selection

`src/lib/layout/layout-mode.ts` picks the layout from viewport facts read in `src/lib/layout/viewport-facts.ts`:

1. Two horizontal segments (vertical hinge): unfolded.
2. Two vertical segments (horizontal hinge), or the folded posture: half-open.
3. Otherwise width: compact below 600 px, medium below 1000 px, expanded from 1000 px.

Segments come from the `horizontal-viewport-segments` / `vertical-viewport-segments` media queries, falling back to `window.viewport.segments`; posture from `device-posture: folded`, falling back to `navigator.devicePosture`. Changes to size, segments or posture re-flow live. One DOM is re-arranged with CSS grid (`src/lib/ui/EditorShell.svelte`), so selection, divider position and scroll survive every switch. Hinge track sizes come from `env(viewport-segment-*)`. The photo viewer stays on the image segment; dialogs and the update bar stay on the touch segment.

This follows "hinge direction alone picks side-by-side or stacked". The table above asks for vertical segments *and* the folded posture for half-open; a horizontal hinge without a posture report is treated as half-open here.

### Differences from the mocks

- Quality is four buttons (Low, Medium, High, Lossless), the converter's four quality levels (owner decision, 2026-12-09). The mocks show the same.
- The image is fitted whole (`contain`), never cropped (owner decision, 2026-12-09). The mock artwork fills its area only because it has no fixed shape. The SDR/HDR divider line, its handle and its drag range are confined to the displayed photo, not the whole preview area (`containRect` in `src/lib/ui/compare-divider.ts`); the SDR and HDR badges and the Remove and full-screen buttons stay at the preview area's corners above the line.
- The preview has Remove and full-screen buttons. Full screen opens the existing photo viewer (swipe, zoom, compare).
- The header shows Pause/Resume next to Cancel while converting (owner decision, 2026-12-09). Cancel stops the run now (the current image is marked cancelled, the rest stay queued); Pause finishes the current image first.
- Settings stays in the header in every layout (the mocks only show it in compact). In compact it is hidden while converting, as in the mock.
- The caption shows output size instead of pixel dimensions, which the app does not read.
- Ready thumbnails have no mark; saved ones show a check. The two compact mocks disagree on this.
- The "Add images" tile stays in the strip while converting, so adding stays reachable when Cancel replaces Add.

### Progress ticks

Ticked screens differ only as listed above or by open points (the settings list).

### Where unmocked features went

- Settings, Advanced: inference backend, checkpointing, keep screen awake, send debug report, remove all images, processing status, runtime status, offline readiness.
- Settings, About: about page, What is HDR?, source code, version.
- Save sheet: share, download ZIP, download files; scope "All finished" or "This image".
- Stale results: "N outdated · Reprocess" in the Adjust panel.
- Queue keyboard: arrows, Home and End move the selection; Delete removes.

## Screens and progress

Tick a screen when the app matches its mock in structure, wording and states at that size.

### compact

- [x] Implemented

Image on top with the SDR/HDR divider, thumbnail strip, Adjust and Save all at thumb reach.

[mock](mocks/compact.html) · 390 x 844

![compact](renders/compact.png)

### unfolded-two-pane

- [x] Implemented

Vertical hinge. Image on one side, queue and controls on the other. Nothing crosses the hinge.

[mock](mocks/unfolded-two-pane.html) · 800 x 844

![unfolded-two-pane](renders/unfolded-two-pane.png)

### half-open-tabletop

- [x] Implemented

Horizontal hinge, device partly folded. Image on the upright half, everything touchable on the flat half.

[mock](mocks/half-open-tabletop.html) · 844 x 800

![half-open-tabletop](renders/half-open-tabletop.png)

### expanded-three-column

- [x] Implemented

Queue, image, and an Adjust inspector.

[mock](mocks/expanded-three-column.html) · 1280 x 800

![expanded-three-column](renders/expanded-three-column.png)

### visionos

Not applicable: no visionOS web layout.

[mock](mocks/visionos.html) · 1280 x 800

### compact-adjust-sheet

- [x] Implemented

Adjust opens as a sheet over the lower half; the image stays visible. Presets above the sliders.

[mock](mocks/compact-adjust-sheet.html) · 390 x 844

![compact-adjust-sheet](renders/compact-adjust-sheet.png)

### compact-empty

- [x] Implemented

Nothing added yet. One large add target; Files and Photos at thumb reach. On the web the target also takes drag and drop.

[mock](mocks/compact-empty.html) · 390 x 844

![compact-empty](renders/compact-empty.png)

### compact-converting-failed

- [x] Implemented

Batch progress and Cancel on top. Each thumbnail shows its state. A failed item shows its reason with Remove, Copy details and Retry. Finished items can be saved while others fail.

[mock](mocks/compact-converting-failed.html) · 390 x 844

![compact-converting-failed](renders/compact-converting-failed.png)

### compact-settings

- [x] Implemented

Global settings in four groups: Output, Metadata, Gain map, Advanced.

[mock](mocks/compact-settings.html) · 390 x 844

![compact-settings](renders/compact-settings.png)

### medium-two-pane

- [x] Implemented

Two panes with a normal gutter: image, then queue, adjustments and Save all.

[mock](mocks/medium-two-pane.html) · 820 x 700

![medium-two-pane](renders/medium-two-pane.png)

### iphone-duo-landscape

- [x] Implemented

iPhone Duo inner screen, 1.42:1, hinge vertical (drawn at 890 x 626 pt, derived from 2670 x 1878 px; point size unconfirmed).

[mock](mocks/iphone-duo-landscape.html) · 890 x 626

![iphone-duo-landscape](renders/iphone-duo-landscape.png)

### iphone-duo-portrait

- [x] Implemented

iPhone Duo inner screen rotated, 1:1.42, hinge horizontal.

[mock](mocks/iphone-duo-portrait.html) · 626 x 890

![iphone-duo-portrait](renders/iphone-duo-portrait.png)

### z-fold8-ultra-portrait

- [x] Implemented

Galaxy Z Fold8 Ultra inner screen, 9:10, hinge vertical (752 x 835 CSS px from 2256 x 2504 px).

[mock](mocks/z-fold8-ultra-portrait.html) · 752 x 835

![z-fold8-ultra-portrait](renders/z-fold8-ultra-portrait.png)

### z-fold8-ultra-landscape

- [x] Implemented

Galaxy Z Fold8 Ultra inner screen rotated, 10:9, hinge horizontal.

[mock](mocks/z-fold8-ultra-landscape.html) · 835 x 752

![z-fold8-ultra-landscape](renders/z-fold8-ultra-landscape.png)
