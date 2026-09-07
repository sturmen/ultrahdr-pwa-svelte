import * as fs from 'fs';
import { promisify } from 'util';
import * as path from 'path';
import { vi } from 'vitest';
import { execFile as execFileCallback } from 'child_process';

export type PreservedHeicResult = {
  gainMap: ImageData;
  sdr: ImageData;
  name: string;
  gainMapMetadata?: unknown;
  gainMapHeadroom?: unknown;
};

const execFile = promisify(execFileCallback);

type HeicFixtureProbe = {
  kind: 'preserved' | 'discarded' | 'hdr-intent' | 'decoded-raster';
  fileType?: string;
  gainMapWidth?: number;
  gainMapHeight?: number;
  sdrWidth?: number;
  sdrHeight?: number;
  isMonochrome?: boolean;
  hasNonZeroPixels?: boolean;
  format?: 'rgba1010102' | 'rgbaf16';
  ct?: 'pq' | 'hlg' | 'linear';
  width?: number;
  height?: number;
  strideBytes?: number;
  pixelFormat?: 'rgba8';
  bitDepth?: number;
  logLines: string[];
};

type HdrIntentFixtureProbe =
  | {
      kind: 'hdr-intent';
      format: 'rgba1010102' | 'rgbaf16';
      ct: 'pq' | 'hlg' | 'linear';
      width: number;
      height: number;
      strideBytes: number;
      dataByteLength: number;
      bitsPerPixel: number | null;
      diagnosticsEventNames: string[];
      logLines: string[];
    }
  | {
      kind: 'hdr-intent-failed';
      message: string;
      code: number | null;
      bitsPerPixel: number | null;
      primaries: number | null;
      transfer: number | null;
      width: number | null;
      height: number | null;
      diagnosticsEventNames: string[];
      logLines: string[];
    };

export function installRealFixtureConsoleSpies() {
  const originalLog = global.console.log;
  const originalError = global.console.error;
  const originalWarn = global.console.warn;

  global.console.log = vi.fn((...args: unknown[]) => process.stdout.write(args.join(' ') + '\n'));
  global.console.error = vi.fn((...args: unknown[]) => process.stderr.write(args.join(' ') + '\n'));
  global.console.warn = vi.fn((...args: unknown[]) => process.stderr.write(args.join(' ') + '\n'));

  return () => {
    global.console.log = originalLog;
    global.console.error = originalError;
    global.console.warn = originalWarn;
  };
}

export function installLibheifFetchMock() {
  const originalFetch = global.fetch;

  global.fetch = vi.fn(async (url: URL | string) => {
    const urlString = url.toString();
    if (urlString.includes('libheif.wasm')) {
      const wasmPath = path.resolve(process.cwd(), 'node_modules/libheif-js/libheif-wasm/libheif.wasm');
      const assetsWasm = path.resolve(process.cwd(), 'assets', 'libheif.wasm');
      let buffer: Buffer;

      if (fs.existsSync(wasmPath)) {
        buffer = fs.readFileSync(wasmPath);
      } else if (fs.existsSync(assetsWasm)) {
        buffer = fs.readFileSync(assetsWasm);
      } else {
        throw new Error(`Could not find libheif.wasm at ${wasmPath} or ${assetsWasm}`);
      }

      return {
        ok: true,
        status: 200,
        arrayBuffer: () => Promise.resolve(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)),
        text: () => Promise.resolve(''),
      } as Response;
    }

    if (urlString.includes('libheif-bundle.mjs')) {
      const candidates = [
        path.resolve(process.cwd(), 'node_modules/libheif-js/libheif-wasm/libheif-bundle.mjs'),
        path.resolve(process.cwd(), 'assets', 'libheif-bundle.mjs'),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
          const text = fs.readFileSync(candidate, 'utf8');
          return {
            ok: true,
            status: 200,
            text: () => Promise.resolve(text),
            arrayBuffer: () => Promise.resolve(new TextEncoder().encode(text).buffer),
          } as Response;
        }
      }
      throw new Error(`Could not find libheif-bundle.mjs in any of: ${candidates.join(', ')}`);
    }

    if (!originalFetch) {
      throw new Error(`Unexpected fetch without original implementation: ${urlString}`);
    }

    return originalFetch(url);
  });

  return () => {
    global.fetch = originalFetch;
  };
}

export function loadTestFile(filename: string) {
  const mediaPath = path.resolve(process.cwd(), 'fixtures');
  const filePath = path.join(mediaPath, filename);
  const buffer = fs.readFileSync(filePath);
  const file = new File([buffer], filename, { type: 'image/heic' });

  if (!file.arrayBuffer) {
    file.arrayBuffer = async () => new Uint8Array(buffer).buffer;
  }

  return { file, buffer };
}

export function isMonochrome(imageData: ImageData, tolerance = 5) {
  const { data, width, height } = imageData;
  const pixelCount = width * height;
  const step = Math.max(1, Math.floor(pixelCount / 1000));
  let maxDiff = 0;
  let colorPixelCount = 0;

  for (let i = 0; i < pixelCount; i += step) {
    const idx = i * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const diff = Math.max(Math.abs(r - g), Math.abs(r - b), Math.abs(g - b));
    maxDiff = Math.max(maxDiff, diff);
    if (diff > tolerance) {
      colorPixelCount++;
    }
  }

  const sampledCount = Math.ceil(pixelCount / step);
  const colorRatio = colorPixelCount / sampledCount;

  return {
    isMonochrome: colorRatio < 0.05,
    maxDiff,
    colorRatio,
    sampledCount,
  };
}

export async function runHeicFixtureProbe(
  filename: string,
  discardGainMap: boolean,
): Promise<HeicFixtureProbe> {
  const configPath = path.resolve(process.cwd(), 'vite.config.test.ts');
const childProgram = `
import fs from 'fs';
import path from 'path';
import { createServer, loadConfigFromFile, mergeConfig } from 'vite';

const filename = process.env.HEIC_FIXTURE_FILENAME;
const discardFlag = process.env.HEIC_DISCARD_GAIN_MAP;
const discardGainMap = discardFlag === 'true';
const logs = [];
const originalLog = console.log;
const originalWarn = console.warn;
const originalError = console.error;
const originalImageData = global.ImageData;

console.log = (...args) => {
  logs.push(args.join(' '));
  originalLog(...args);
};
console.warn = (...args) => {
  logs.push(args.join(' '));
  originalWarn(...args);
};
console.error = (...args) => {
  logs.push(args.join(' '));
  originalError(...args);
};

const loaded = await loadConfigFromFile({ command: 'serve', mode: 'test' }, ${JSON.stringify(configPath)});
const config = mergeConfig(loaded.config, {
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  define: { 'import.meta.env.VITEST': 'true' },
  server: { middlewareMode: true, hmr: false },
});
const server = await createServer(config);
const originalFetch = global.fetch;

class ImageDataShim {
  constructor(data, width, height, options = {}) {
    this.data = data instanceof Uint8ClampedArray ? data : new Uint8ClampedArray(data);
    this.width = width;
    this.height = height;
    this.colorSpace = options.colorSpace || 'srgb';
  }
}

global.ImageData = typeof originalImageData === 'function' ? originalImageData : ImageDataShim;

function isMonochrome(imageData, tolerance = 5) {
  const { data, width, height } = imageData;
  const pixelCount = width * height;
  const step = Math.max(1, Math.floor(pixelCount / 1000));
  let colorPixelCount = 0;

  for (let i = 0; i < pixelCount; i += step) {
    const idx = i * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    const diff = Math.max(Math.abs(r - g), Math.abs(r - b), Math.abs(g - b));
    if (diff > tolerance) {
      colorPixelCount++;
    }
  }

  const sampledCount = Math.ceil(pixelCount / step);
  return (colorPixelCount / sampledCount) < 0.05;
}

global.fetch = async (url) => {
  if (url.toString().includes('libheif-bundle.mjs')) {
    return new Response(fs.readFileSync('node_modules/libheif-js/libheif-wasm/libheif-bundle.mjs'));
  }
  if (url.toString().includes('libheif.wasm')) {
    const wasmPath = path.resolve(process.cwd(), 'node_modules/libheif-js/libheif-wasm/libheif.wasm');
    const assetsWasm = path.resolve(process.cwd(), 'assets', 'libheif.wasm');
    const buffer = fs.existsSync(wasmPath) ? fs.readFileSync(wasmPath) : fs.readFileSync(assetsWasm);
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
    };
  }
  return originalFetch(url);
};

try {
  const mod = await server.ssrLoadModule('/src/lib/heic-processing.js');
  const filePath = path.resolve(process.cwd(), 'fixtures', filename);
  const buffer = fs.readFileSync(filePath);
  const file = new File([buffer], filename, { type: 'image/heic' });
  const result = await mod.processHeic(file, { discardGainMap });

  if (result?.kind === 'hdr-intent-heif') {
    console.log(JSON.stringify({
      kind: 'hdr-intent',
      format: result.hdrIntent.format,
      ct: result.hdrIntent.ct,
      width: result.hdrIntent.width,
      height: result.hdrIntent.height,
      strideBytes: result.hdrIntent.strideBytes,
      logLines: logs,
    }));
  } else if (result?.pixelFormat === 'rgba8' && result?.data) {
    console.log(JSON.stringify({
      kind: 'decoded-raster',
      width: result.width,
      height: result.height,
      strideBytes: result.strideBytes,
      pixelFormat: result.pixelFormat,
      bitDepth: result.bitDepth,
      logLines: logs,
    }));
  } else if (result instanceof File) {
    console.log(JSON.stringify({
      kind: 'discarded',
      fileType: result.type,
      logLines: logs,
    }));
  } else {
    const hasNonZeroPixels = Array.from(result.gainMap.data.slice(0, 100)).some((value) => value > 0);
    console.log(JSON.stringify({
      kind: 'preserved',
      gainMapWidth: result.gainMap.width,
      gainMapHeight: result.gainMap.height,
      sdrWidth: result.sdr.width,
      sdrHeight: result.sdr.height,
      isMonochrome: isMonochrome(result.gainMap),
      hasNonZeroPixels,
      logLines: logs,
    }));
  }
} finally {
  global.fetch = originalFetch;
  global.ImageData = originalImageData;
  await server.close();
}
`.trim();

  const { stdout } = await execFile(
    process.execPath,
    [
      '--max-old-space-size=8192',
      '--input-type=module',
      '-e',
      childProgram,
    ],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        FORCE_COLOR: '0',
        HEIC_FIXTURE_FILENAME: filename,
        HEIC_DISCARD_GAIN_MAP: discardGainMap ? 'true' : 'false',
      },
      maxBuffer: 8 * 1024 * 1024,
    },
  );

  const lines = stdout.trim().split('\n').map((line) => line.trim()).filter(Boolean);
  const summaryLine = lines[lines.length - 1];
  return JSON.parse(summaryLine) as HeicFixtureProbe;
}

export async function runHdrIntentFixtureProbe(
  filename: string,
  memoryTier: 'low' | 'mid' | 'high',
): Promise<HdrIntentFixtureProbe> {
  const configPath = path.resolve(process.cwd(), 'vite.config.test.ts');
  const childProgram = `
import fs from 'fs';
import path from 'path';
import { createServer, loadConfigFromFile, mergeConfig } from 'vite';

const filename = process.env.HEIF_HDR_FIXTURE_FILENAME;
const memoryTier = process.env.HEIF_HDR_MEMORY_TIER;
const logs = [];
const originalLog = console.log;
const originalWarn = console.warn;
const originalError = console.error;
const originalNavigator = global.navigator;
const originalLocalStorage = global.localStorage;

console.log = (...args) => {
  logs.push(args.join(' '));
  originalLog(...args);
};
console.warn = (...args) => {
  logs.push(args.join(' '));
  originalWarn(...args);
};
console.error = (...args) => {
  logs.push(args.join(' '));
  originalError(...args);
};

Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: {
    userAgent: memoryTier === 'low'
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
      : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    deviceMemory: memoryTier === 'high' ? 16 : 4,
  },
});

const localStorageData = new Map();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem(key) {
      return localStorageData.has(key) ? localStorageData.get(key) : null;
    },
    setItem(key, value) {
      localStorageData.set(String(key), String(value));
    },
    removeItem(key) {
      localStorageData.delete(String(key));
    },
    clear() {
      localStorageData.clear();
    },
  },
});

const loaded = await loadConfigFromFile({ command: 'serve', mode: 'test' }, ${JSON.stringify(configPath)});
const config = mergeConfig(loaded.config, {
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, entries: [] },
  define: { 'import.meta.env.VITEST': 'true' },
  server: { middlewareMode: true, hmr: false },
});
const server = await createServer(config);
const originalFetch = global.fetch;

global.fetch = async (url) => {
  if (url.toString().includes('libheif-bundle.mjs')) {
    return new Response(fs.readFileSync('node_modules/libheif-js/libheif-wasm/libheif-bundle.mjs'));
  }
  if (url.toString().includes('libheif.wasm')) {
    const wasmPath = path.resolve(process.cwd(), 'node_modules/libheif-js/libheif-wasm/libheif.wasm');
    const assetsWasm = path.resolve(process.cwd(), 'assets', 'libheif.wasm');
    const buffer = fs.existsSync(wasmPath) ? fs.readFileSync(wasmPath) : fs.readFileSync(assetsWasm);
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
    };
  }
  return originalFetch(url);
};

try {
  const [{ processHeifHdr }, diagnosticsEvents, { default: initLibheif }] = await Promise.all([
    server.ssrLoadModule('/src/lib/heif-hdr-processing.js'),
    server.ssrLoadModule('/src/lib/diagnostics-events.ts'),
    server.ssrLoadModule('/src/lib/libheif-browser.js'),
  ]);
  const filePath = path.resolve(process.cwd(), 'fixtures', filename);
  const buffer = fs.readFileSync(filePath);
  const file = new File([buffer], filename, { type: 'image/heif' });
  const heif = await initLibheif();
  const decoder = new heif.HeifDecoder();
  const images = decoder.decode(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
  const primary = images?.[0];
  const decoded = primary
    ? heif.heif_js_decode_image2(
        primary.handle,
        heif.heif_colorspace.heif_colorspace_RGB,
        heif.heif_chroma.heif_chroma_interleaved_RRGGBBAA_LE,
      )
    : null;
  const interleavedChannel = decoded?.channels?.find((channel) => channel.id === heif.heif_channel.heif_channel_interleaved)
    || decoded?.channels?.[0]
    || null;
  try {
    const result = await processHeifHdr(file);
    const events = diagnosticsEvents.getRecordedDiagnosticsEvents(globalThis);
    const downgradeEvent = events.find((event) => event.name === diagnosticsEvents.DIAGNOSTICS_EVENT_NAMES.processingMemory.hdrIntentFormatDowngraded) || null;

    console.log(JSON.stringify({
      kind: 'hdr-intent',
      format: result.hdrIntent.format,
      ct: result.hdrIntent.ct,
      width: result.hdrIntent.width,
      height: result.hdrIntent.height,
      strideBytes: result.hdrIntent.strideBytes,
      dataByteLength: result.hdrIntent.data.byteLength,
      bitsPerPixel: Number(interleavedChannel?.bits_per_pixel ?? downgradeEvent?.context?.bitsPerPixel ?? NaN) || null,
      diagnosticsEventNames: events.map((event) => event.name),
      logLines: logs,
    }));
  } catch (err) {
    const events = diagnosticsEvents.getRecordedDiagnosticsEvents(globalThis);
    const failureEvent = events.find((event) => event.name === diagnosticsEvents.DIAGNOSTICS_EVENT_NAMES.processingMemory.hdrIntentDecodeFailed) || null;
    const failureContext = failureEvent?.context || {};
    console.log(JSON.stringify({
      kind: 'hdr-intent-failed',
      message: err instanceof Error ? err.message : String(err),
      code: typeof failureContext.code === 'number' ? failureContext.code : null,
      bitsPerPixel: typeof failureContext.bitsPerPixel === 'number' ? failureContext.bitsPerPixel : null,
      primaries: typeof failureContext.primaries === 'number' ? failureContext.primaries : null,
      transfer: typeof failureContext.transfer === 'number' ? failureContext.transfer : null,
      width: typeof failureContext.width === 'number' ? failureContext.width : null,
      height: typeof failureContext.height === 'number' ? failureContext.height : null,
      diagnosticsEventNames: events.map((event) => event.name),
      logLines: logs,
    }));
  }
} finally {
  global.fetch = originalFetch;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: originalNavigator,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: originalLocalStorage,
  });
  await server.close();
}
`.trim();

  const { stdout } = await execFile(
    process.execPath,
    [
      '--max-old-space-size=8192',
      '--input-type=module',
      '-e',
      childProgram,
    ],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        FORCE_COLOR: '0',
        HEIF_HDR_FIXTURE_FILENAME: filename,
        HEIF_HDR_MEMORY_TIER: memoryTier,
      },
      maxBuffer: 8 * 1024 * 1024,
    },
  );

  const lines = stdout.trim().split('\n').map((line) => line.trim()).filter(Boolean);
  const summaryLine = lines[lines.length - 1];
  return JSON.parse(summaryLine) as HdrIntentFixtureProbe;
}
