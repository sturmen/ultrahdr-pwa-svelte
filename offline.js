const version = "97570cbfce93868ad96ac29c9f41e62a1702c423b02e3c2879b4e213d670d80e";
const files = ["LICENSE","app.js","app_bg.wasm","convert.js","engine/makebetterjpegs.js","engine/makebetterjpegs_bg.wasm","gmnet-onnx-web.js","icon.png","icon.svg","icons/apple-touch-icon.png","icons/layers-192.png","icons/layers-512.png","icons/layers.svg","icons/maskable.png","index.html","manifest.webmanifest","models/gmnet-realworld-global-ort-web.onnx","models/gmnet-realworld-local-ort-web.onnx","models/gmnet-synthetic-global-ort-web.onnx","models/gmnet-synthetic-local-ort-web.onnx","ort/ort-wasm-simd-threaded.mjs","ort/ort-wasm-simd-threaded.wasm","ort/ort.wasm.min.mjs","snippets/makebetterjpegs-gui-11dfd75c43d33037/web/bridge.js","snippets/rune-bcdf3621eaa7cec8/src/platform/web/bridge.js","snippets/rune-bcdf3621eaa7cec8/src/platform/web/cpu_canvas.js","snippets/rune-bcdf3621eaa7cec8/src/platform/web/cpu_canvas_gl.js","snippets/rune-bcdf3621eaa7cec8/src/platform/web/dev_state.js","snippets/rune-bcdf3621eaa7cec8/src/platform/web/health.js","snippets/rune-bcdf3621eaa7cec8/src/platform/web/islands/js_bridge.js","snippets/rune-bcdf3621eaa7cec8/src/platform/web/native_surfaces.js","snippets/rune-bcdf3621eaa7cec8/src/platform/web/pipelines.js","snippets/rune-bcdf3621eaa7cec8/src/platform/web/platform.js","snippets/rune-bcdf3621eaa7cec8/src/platform/web/service_worker.js","snippets/rune-bcdf3621eaa7cec8/src/platform/web/wasm_worker.js","snippets/rune-gpu-4303e599f0048915/src/webgpu/hot.js","snippets/rune-image-290a1f3643548f35/src/from_url.js","snippets/rune-image-290a1f3643548f35/src/persistent/idb.js","snippets/rune-image-290a1f3643548f35/src/transform/web.js","snippets/rune-spell-b55301a9d71ab36f/src/web.js","snippets/rune-text-3b942e9dab7e9790/src/segmenter/web.js","snippets/rune-text-fonts-c55f22749241df22/src/fonts/collate/web.js","snippets/rune-text-fonts-c55f22749241df22/src/fonts/platform_text.js","snippets/rune-text-raster-d0ea3afe13fe1fbc/src/raster/browser_platform.js","snippets/rune-window-24441365a5c360a3/inline0.js"];
// The build prepends the asset list and its content hash. Only application
// assets enter this cache. File handles, input photos and outputs stay in RAM.
const prefix = "makebetterjpegs-" + self.registration.scope + "-";
const cacheName = prefix + version;
const urls = new Set(files.map(file => new URL(file, self.registration.scope).href));

// Fetch the processor and its runtime from the same release even behind a CDN.
function assetUrl(url) {
  return url + "?v=" + version;
}

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files.map(assetUrl))));
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.href === self.registration.scope) url.pathname += "index.html";
  if (url.search === "?v=97570cbfce93") url.search = "";
  if (!urls.has(url.href)) return;
  const asset = assetUrl(url.href);
  event.respondWith(caches.open(cacheName).then(async cache => await cache.match(asset) ?? fetch(asset)));
});
