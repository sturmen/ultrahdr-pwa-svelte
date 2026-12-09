# UI design: preview-first layouts (web app)

Target design for the redesign, and the checklist for tracking how much of it is built. Shared with the other app: the same layouts, wording and states.

## Format

- `mocks/*.html`: one standalone HTML file per screen. Plain HTML and CSS, no scripts, no external assets. Open in any browser at the frame size given below.
- `renders/*.png`: each mock rendered at its frame size (2x), for viewing without a browser.
- This file: the rules the mocks follow, and progress.

## Principles

- **Preview-first.** The image, with a draggable SDR/HDR divider, is the centre of every layout. The queue and adjustments arrange around it.
- **Three parts everywhere:** image, queue, adjustments. Layouts differ only in where the parts sit.
- **The layout follows the window, not the device.** It re-flows live while resizing, rotating or folding. Selection, divider position and scroll position survive every switch.
- **Hinge rule.** When a hinge splits the window, the image takes one side and everything touchable takes the other. Nothing crosses the hinge. Hinge direction alone picks side-by-side or stacked.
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
| Half-open | Two vertical viewport segments and the device posture is folded |
| Medium | 600 to 1000 px without a hinge |
| Expanded | 1000 px and wider |

Use CSS viewport segments and the device-posture media feature where the
browser supports them, and fall back to the width rules where it does not.

The 600 and 1000 thresholds are starting points, not measured against real content.

## Open points

- The Adjust sheet shows stand-in sliders (HDR strength, Rotation). Which settings are per-image and which are global is not decided.
- The settings list is the Apple app's. The web app's may differ.
- iPhone Duo point dimensions are derived from published pixels, not Apple documentation.

## Screens and progress

Tick a screen when the app matches its mock in structure, wording and states at that size.

### compact

- [ ] Implemented

Image on top with the SDR/HDR divider, thumbnail strip, Adjust and Save all at thumb reach.

[mock](mocks/compact.html) · 390 x 844

![compact](renders/compact.png)

### unfolded-two-pane

- [ ] Implemented

Vertical hinge. Image on one side, queue and controls on the other. Nothing crosses the hinge.

[mock](mocks/unfolded-two-pane.html) · 800 x 844

![unfolded-two-pane](renders/unfolded-two-pane.png)

### half-open-tabletop

- [ ] Implemented

Horizontal hinge, device partly folded. Image on the upright half, everything touchable on the flat half.

[mock](mocks/half-open-tabletop.html) · 844 x 800

![half-open-tabletop](renders/half-open-tabletop.png)

### expanded-three-column

- [ ] Implemented

Queue, image, and an Adjust inspector.

[mock](mocks/expanded-three-column.html) · 1280 x 800

![expanded-three-column](renders/expanded-three-column.png)

### visionos

Not applicable: no visionOS web layout.

[mock](mocks/visionos.html) · 1280 x 800

### compact-adjust-sheet

- [ ] Implemented

Adjust opens as a sheet over the lower half; the image stays visible. Presets above the sliders.

[mock](mocks/compact-adjust-sheet.html) · 390 x 844

![compact-adjust-sheet](renders/compact-adjust-sheet.png)

### compact-empty

- [ ] Implemented

Nothing added yet. One large add target; Files and Photos at thumb reach. On the web the target also takes drag and drop.

[mock](mocks/compact-empty.html) · 390 x 844

![compact-empty](renders/compact-empty.png)

### compact-converting-failed

- [ ] Implemented

Batch progress and Cancel on top. Each thumbnail shows its state. A failed item shows its reason with Remove, Copy details and Retry. Finished items can be saved while others fail.

[mock](mocks/compact-converting-failed.html) · 390 x 844

![compact-converting-failed](renders/compact-converting-failed.png)

### compact-settings

- [ ] Implemented

Global settings in four groups: Output, Metadata, Gain map, Advanced.

[mock](mocks/compact-settings.html) · 390 x 844

![compact-settings](renders/compact-settings.png)

### medium-two-pane

- [ ] Implemented

Two panes with a normal gutter: image, then queue, adjustments and Save all.

[mock](mocks/medium-two-pane.html) · 820 x 700

![medium-two-pane](renders/medium-two-pane.png)

### iphone-duo-landscape

- [ ] Implemented

iPhone Duo inner screen, 1.42:1, hinge vertical (drawn at 890 x 626 pt, derived from 2670 x 1878 px; point size unconfirmed).

[mock](mocks/iphone-duo-landscape.html) · 890 x 626

![iphone-duo-landscape](renders/iphone-duo-landscape.png)

### iphone-duo-portrait

- [ ] Implemented

iPhone Duo inner screen rotated, 1:1.42, hinge horizontal.

[mock](mocks/iphone-duo-portrait.html) · 626 x 890

![iphone-duo-portrait](renders/iphone-duo-portrait.png)

### z-fold8-ultra-portrait

- [ ] Implemented

Galaxy Z Fold8 Ultra inner screen, 9:10, hinge vertical (752 x 835 CSS px from 2256 x 2504 px).

[mock](mocks/z-fold8-ultra-portrait.html) · 752 x 835

![z-fold8-ultra-portrait](renders/z-fold8-ultra-portrait.png)

### z-fold8-ultra-landscape

- [ ] Implemented

Galaxy Z Fold8 Ultra inner screen rotated, 10:9, hinge horizontal.

[mock](mocks/z-fold8-ultra-landscape.html) · 835 x 752

![z-fold8-ultra-landscape](renders/z-fold8-ultra-landscape.png)
