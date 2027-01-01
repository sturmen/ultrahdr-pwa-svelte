// Keep the gain map attached to the JPEG so the browser can adapt it to the
// actual screen. The media query alone cannot supply a numeric headroom.
let currentScreen;
let watch;
let device;
let triedGPU = false;

async function prepareGPU() {
  triedGPU = true;
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) return;
    device = await adapter.requestDevice();
    device.lost.then(() => {
      device = undefined;
      refresh();
    });
    refresh();
  } catch {
    // Keep the SDR fallback for manual previews without a usable device.
  }
}
const high = matchMedia("(dynamic-range: high)");

function refresh() {
  const ev = currentScreen?.hdrHeadroom;
  const known = Number.isFinite(ev) && ev >= 0;
  const hdr = known ? ev > 0 : high.matches;
  if (!hdr) clearPreview();
  watch(hdr, known ? ev : undefined, hdr && !!device);
  if (hdr && !triedGPU) prepareGPU();
}

export async function watchDisplay(callback) {
  watch = callback;
  high.addEventListener("change", refresh);
  refresh();
  // Never prompt for window-management access to display a local photo.
  if (!window.getScreenDetails || !navigator.permissions) return;
  try {
    const permission = await navigator.permissions.query({ name: "window-management" });
    if (permission.state !== "granted") return;
    const screens = await window.getScreenDetails();
    const update = () => {
      currentScreen?.removeEventListener("hdrheadroomchange", refresh);
      currentScreen = screens.currentScreen;
      currentScreen.addEventListener("hdrheadroomchange", refresh);
      refresh();
    };
    screens.addEventListener("currentscreenchange", update);
    update();
  } catch {
    // The screen API is optional. The browser still adapts HDR images.
  }
}

let preview;
let layer;
let marker;
let url;

export function clearPreview() {
  if (!preview) return;
  if (url) URL.revokeObjectURL(url);
  layer.remove();
  preview = layer = marker = url = undefined;
}

// No GPU image processing. Publish the CPU reconstruction directly to the
// extended-range presentation texture. Fall back if extended mode is ignored.
export function floatCanvas(width, height, colorSpace, bytes) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("webgpu");
  ctx.configure({
    device, format: "rgba16float", colorSpace, toneMapping: {mode: "extended"},
    usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
  });
  if (ctx.getConfiguration?.().toneMapping?.mode !== "extended") {
    ctx.unconfigure();
    throw new Error("Extended range unavailable");
  }
  device.queue.writeTexture(
    {texture: ctx.getCurrentTexture()}, bytes, {bytesPerRow: width * 8}, [width, height],
  );
  return canvas;
}

export function photo(bytes) {
  return new Blob([bytes], { type: "image/jpeg" });
}

function rect(element, [x, y, w, h]) {
  Object.assign(element.style, {
    left: x + "px", top: y + "px", width: w + "px", height: h + "px",
  });
}

export function showPreview(source, bounds, placement, probe) {
  if (preview !== source) {
    clearPreview();
    preview = source;
    layer = document.createElement("div");
    layer.id = "hdr-preview";
    layer.setAttribute("aria-hidden", "true");
    layer.style.cssText = "position:fixed;overflow:hidden;pointer-events:none;z-index:1";
    const image = source instanceof Blob ? new Image() : source;
    if (source instanceof Blob) {
      image.alt = "";
      image.onerror = () => {
        if (preview !== source) return;
        clearPreview();
        watch(false, 0, false);
      };
      url = URL.createObjectURL(source);
      image.src = url;
    }
    image.style.cssText = "position:absolute;object-fit:contain;dynamic-range-limit:no-limit";
    marker = document.createElement("div");
    marker.style.cssText = "position:absolute;border-radius:50%;border:1px solid white;outline:1px solid black;box-sizing:border-box";
    layer.append(image, marker);
    document.body.append(layer);
  }
  rect(layer, bounds);
  const image = layer.firstChild;
  rect(image, placement.length ? placement : [0, 0, bounds[2], bounds[3]]);
  image.style.imageRendering = placement.length ? "pixelated" : "auto";
  marker.hidden = !probe.length;
  if (probe.length) rect(marker, [probe[0] - 7, probe[1] - 7, 14, 14]);
}
