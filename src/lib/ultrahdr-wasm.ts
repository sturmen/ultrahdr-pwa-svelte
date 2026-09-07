import type {
  HdrIntentColorGamut,
  HdrIntentColorRange,
  HdrIntentColorTransfer,
} from './processing-types.js';
import {
  fetchRuntimeAssetBuffer,
  fetchRuntimeAssetText,
  resolveRuntimeAssetUrl,
  resolveVersionedRuntimeAssetPath,
} from './runtime-assets.ts';
import {
  ULTRAHDR_WASM_BINARY_ASSET,
  ULTRAHDR_WASM_SCRIPT_ASSET,
} from './runtime-asset-definitions.ts';

type HdrIntentFormat = 'rgba1010102' | 'rgbaf16' | 'p010';
type ReusableBufferName = 'hdrIntentImage';

interface RuntimeGlobal {
  UHDREncoderModule?: unknown;
  window?: {
    UHDREncoderModule?: unknown;
  };
}

interface ReusableBuffer {
  ptr: number;
  capacity: number;
}

interface WasmFactoryOptions {
  wasmBinary: ArrayBuffer;
  locateFile: (path: string) => string;
}

interface WasmModule {
  HEAPU8: Uint8Array;
  buffer?: ArrayBufferLike;
  wasmMemory?: unknown;
  UTF8ToString(ptr: number): string;
  getValue(ptr: number, type: 'i32'): number;
  _malloc(size: number): number;
  _free(ptr: number): void;
  _wasm_create_encoder(): number;
  _wasm_release_encoder(encoder: number): void;
  _wasm_reset_encoder(encoder: number): void;
  _wasm_enc_set_exif_data(encoder: number, dataPtr: number, size: number, capacity: number): number;
  _wasm_enc_set_hdr_intent_image(
    encoder: number,
    dataPtr: number,
    width: number,
    height: number,
    stride: number,
    formatCode: number,
    cgCode: number,
    ctCode: number,
    rangeCode: number,
  ): number;
  _wasm_encode(encoder: number, quality: number): number;
  _wasm_get_encoded_data(encoder: number, sizePtr: number): number;
  _wasm_free_encoded_data(encoder: number, dataPtr: number | null): void;
  _wasm_get_error_message(encoder: number): number;
}

type WasmFactory = (options: WasmFactoryOptions) => Promise<WasmModule>;

interface ImageAllocation {
  dataPtr: number;
  stride: number;
}

export interface HdrIntentImageDescriptor {
  strideBytes?: number;
  format?: HdrIntentFormat;
  cg?: HdrIntentColorGamut;
  ct?: HdrIntentColorTransfer;
  range?: HdrIntentColorRange;
}

export interface WasmStatus {
  loaded: boolean;
  module: WasmModule | null;
  error: unknown;
}

let _wasmModule: WasmModule | null = null;
let _wasmLoaded = false;
let _wasmLoadError: unknown = null;

function getRuntimeGlobal(): RuntimeGlobal {
  return (typeof globalThis !== 'undefined' ? globalThis : {}) as RuntimeGlobal;
}

function toWasmFactory(candidate: unknown): WasmFactory | null {
  return typeof candidate === 'function' ? (candidate as WasmFactory) : null;
}

function getGlobalWasmFactory(): WasmFactory | null {
  const runtimeGlobal = getRuntimeGlobal();
  return toWasmFactory(runtimeGlobal.UHDREncoderModule ?? runtimeGlobal.window?.UHDREncoderModule);
}

async function loadWasmFactoryViaModuleImport(wasmJsPath: string): Promise<WasmFactory> {
  const importedModule = (await import(/* @vite-ignore */ wasmJsPath)) as {
    default?: unknown;
    UHDREncoderModule?: unknown;
  };
  const moduleFactory = toWasmFactory(importedModule.default ?? importedModule.UHDREncoderModule);
  if (moduleFactory) {
    return moduleFactory;
  }

  const globalFactory = getGlobalWasmFactory();
  if (globalFactory) {
    return globalFactory;
  }

  throw new Error('UHDREncoderModule not found after module import');
}

async function loadWasmFactoryViaEval(wasmJsPath: string): Promise<WasmFactory> {
  const { asset: source } = await fetchRuntimeAssetText(ULTRAHDR_WASM_SCRIPT_ASSET);
  const evaluateFactory = new Function(
    `${source}\n` +
      'return (typeof UHDREncoderModule === "function" ? UHDREncoderModule : ' +
      '(typeof globalThis !== "undefined" ? globalThis.UHDREncoderModule : null));',
  ) as () => unknown;
  const evaluatedFactory = toWasmFactory(evaluateFactory());
  if (!evaluatedFactory) {
    throw new Error('UHDREncoderModule not found after script evaluation');
  }

  getRuntimeGlobal().UHDREncoderModule = evaluatedFactory;
  return evaluatedFactory;
}

async function loadWasmFactoryViaScriptTag(wasmJsPath: string): Promise<WasmFactory> {
  return new Promise<WasmFactory>((resolve, reject) => {
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      reject(new Error(`Timed out loading WASM script from ${wasmJsPath}`));
    }, 3_000);

    const settle = (callback: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeoutId);
      callback();
    };

    const existingScript = document.querySelector<HTMLScriptElement>(`script[src="${wasmJsPath}"]`);
    if (existingScript) {
      const existingFactory = getGlobalWasmFactory();
      if (existingFactory) {
        settle(() => resolve(existingFactory));
        return;
      }

      existingScript.addEventListener(
        'load',
        () => {
          const loadedFactory = getGlobalWasmFactory();
          if (loadedFactory) {
            settle(() => resolve(loadedFactory));
            return;
          }
          settle(() => reject(new Error('UHDREncoderModule not found after script load')));
        },
        { once: true },
      );
      existingScript.addEventListener(
        'error',
        () => {
          settle(() => reject(new Error(`Failed to load WASM script from ${wasmJsPath}`)));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = wasmJsPath;
    script.async = true;
    script.onload = () => {
      console.log('[WASM] Script loaded from:', wasmJsPath);
      const loadedFactory = getGlobalWasmFactory();
      if (loadedFactory) {
        settle(() => resolve(loadedFactory));
        return;
      }
      settle(() => reject(new Error('UHDREncoderModule not defined after loading script')));
    };
    script.onerror = () => {
      settle(() => reject(new Error(`Failed to load WASM script from ${wasmJsPath}`)));
    };
    document.head.appendChild(script);
  });
}

async function loadWasmFactory(): Promise<WasmFactory> {
  const preloadedFactory = getGlobalWasmFactory();
  if (preloadedFactory) {
    return preloadedFactory;
  }

  const wasmJsPath = resolveRuntimeAssetUrl(ULTRAHDR_WASM_SCRIPT_ASSET);
  console.log('[WASM] Loading from:', wasmJsPath);

  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    try {
      return await loadWasmFactoryViaScriptTag(wasmJsPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/Timed out loading WASM script/i.test(message)) {
        throw error;
      }
      return loadWasmFactoryViaEval(wasmJsPath);
    }
  }

  try {
    return await loadWasmFactoryViaModuleImport(wasmJsPath);
  } catch {
    return loadWasmFactoryViaEval(wasmJsPath);
  }
}

async function loadWasmModule(): Promise<void> {
  if (_wasmLoaded && _wasmModule) {
    return;
  }
  if (_wasmLoadError) {
    throw _wasmLoadError;
  }

  try {
    const UHDREncoderModule = await loadWasmFactory();
    const wasmBinaryPath = resolveRuntimeAssetUrl(ULTRAHDR_WASM_BINARY_ASSET);
    console.log('[WASM] WASM binary path:', wasmBinaryPath);
    console.log('[WASM] Pre-fetching WASM binary...');
    const { asset: wasmBinary } = await fetchRuntimeAssetBuffer(ULTRAHDR_WASM_BINARY_ASSET);
    console.log('[WASM] WASM binary fetched:', wasmBinary.byteLength, 'bytes');

    _wasmModule = await UHDREncoderModule({
      wasmBinary,
      locateFile: (path: string): string => {
        if (path.endsWith('.wasm')) {
          return wasmBinaryPath;
        }
        return path;
      },
    });

    _wasmLoaded = true;
    console.log('[WASM] libultrahdr module initialized');
    console.log('[WASM] Module keys:', Object.keys(_wasmModule));
    console.log('[WASM] Module.HEAPU8 type:', typeof _wasmModule.HEAPU8);
    console.log('[WASM] Module.buffer type:', typeof _wasmModule.buffer);
    console.log('[WASM] Module.wasmMemory type:', typeof _wasmModule.wasmMemory);
  } catch (error) {
    _wasmLoadError = error;
    console.error('[WASM] Failed to load module:', error);
    throw error;
  }
}

export function isWasmLoaded(): boolean {
  return _wasmLoaded && _wasmModule !== null;
}

function getWasmModule(): WasmModule {
  if (_wasmModule === null) {
    throw new Error('WASM module has not been loaded');
  }
  return _wasmModule;
}

export class UHDREncoder {
  private _encoder: number | null = null;
  private _allocatedMemory: number[] = [];
  private _reusableBuffers: Record<ReusableBufferName, ReusableBuffer | null> = {
    hdrIntentImage: null,
  };
  private _initialized = false;

  async init(): Promise<void> {
    await loadWasmModule();
    const module = getWasmModule();

    this._encoder = module._wasm_create_encoder();
    if (!this._encoder) {
      throw new Error('Failed to create WASM encoder');
    }
    this._initialized = true;
    console.log('[WASM] Encoder created:', this._encoder);
  }

  isInitialized(): boolean {
    return this._initialized && this._encoder !== null;
  }

  setExifData(exifPayload: Uint8Array): void {
    const encoder = this.requireEncoder();
    if (!(exifPayload instanceof Uint8Array) || exifPayload.length === 0) {
      return;
    }

    const module = getWasmModule();
    const size = exifPayload.length;
    const ptr = module._malloc(size);
    if (!ptr) {
      throw new Error(`Failed to allocate ${size} bytes for EXIF payload`);
    }

    new Uint8Array(module.HEAPU8.buffer).set(exifPayload, ptr);

    try {
      const result = module._wasm_enc_set_exif_data(encoder, ptr, size, size);
      this._checkResult(result, 'Failed to set EXIF payload');
    } finally {
      module._free(ptr);
    }
  }

  setHDRIntentImage(
    data: Uint8Array,
    width: number,
    height: number,
    descriptor: HdrIntentImageDescriptor = {},
  ): void {
    const encoder = this.requireEncoder();

    const format = descriptor.format ?? 'rgba1010102';
    const cg = descriptor.cg ?? 'bt2100';
    const ct = descriptor.ct ?? 'pq';
    const range = descriptor.range ?? 'full';
    const bytesPerPixel = format === 'rgbaf16' ? 8 : 4;
    const strideBytes = descriptor.strideBytes ?? width * bytesPerPixel;

    const formatCodeMap: Record<HdrIntentFormat, number> = {
      p010: 0,
      rgba1010102: 5,
      rgbaf16: 4,
    };
    const cgCodeMap: Record<HdrIntentColorGamut, number> = {
      bt709: 0,
      displayp3: 1,
      bt2100: 2,
    };
    const ctCodeMap: Record<HdrIntentColorTransfer, number> = {
      linear: 0,
      hlg: 1,
      pq: 2,
      srgb: 3,
    };
    const rangeCodeMap: Record<HdrIntentColorRange, number> = {
      limited: 0,
      full: 1,
    };

    const formatCode = formatCodeMap[format];
    const cgCode = cgCodeMap[cg];
    const ctCode = ctCodeMap[ct];
    const rangeCode = rangeCodeMap[range];

    if (!Number.isInteger(formatCode) || (format !== 'rgba1010102' && format !== 'rgbaf16')) {
      throw new Error(`Unsupported HDR intent format for WASM encoder: ${format}`);
    }
    if (!Number.isInteger(cgCode) || !Number.isInteger(ctCode) || !Number.isInteger(rangeCode)) {
      throw new Error(`Unsupported HDR intent color descriptor: cg=${cg} ct=${ct} range=${range}`);
    }

    const module = getWasmModule();
    const allocation = this._allocateImageData(
      data,
      width,
      height,
      strideBytes,
      'HDRIntent',
      'hdrIntentImage',
    );
    const result = module._wasm_enc_set_hdr_intent_image(
      encoder,
      allocation.dataPtr,
      width,
      height,
      allocation.stride,
      formatCode,
      cgCode,
      ctCode,
      rangeCode,
    );
    this._checkResult(result, 'Failed to set HDR intent image');
  }

  encode(quality = 90): void {
    const encoder = this.requireEncoder();
    const result = getWasmModule()._wasm_encode(encoder, quality);
    this._checkResult(result, 'Encoding failed');
  }

  getEncodedData(): Uint8Array | null {
    const encoder = this.requireEncoder();
    const module = getWasmModule();
    const sizePtr = module._malloc(4);

    try {
      const dataPtr = module._wasm_get_encoded_data(encoder, sizePtr);
      if (!dataPtr) {
        return null;
      }

      const size = module.getValue(sizePtr, 'i32');
      if (size <= 0) {
        return null;
      }

      const result = new Uint8Array(size);
      for (let index = 0; index < size; index += 1) {
        result[index] = module.HEAPU8[dataPtr + index];
      }
      return result;
    } finally {
      module._free(sizePtr);
    }
  }

  freeEncodedData(): void {
    if (!this._initialized || this._encoder === null) {
      return;
    }

    getWasmModule()._wasm_free_encoded_data(this._encoder, null);
  }

  getErrorMessage(): string {
    if (!this._initialized || this._encoder === null) {
      return 'Encoder not initialized';
    }

    const module = getWasmModule();
    const msgPtr = module._wasm_get_error_message(this._encoder);
    if (!msgPtr) {
      return 'Unknown error';
    }

    return module.UTF8ToString(msgPtr);
  }

  reset(): void {
    if (!this._initialized || this._encoder === null) {
      return;
    }

    getWasmModule()._wasm_reset_encoder(this._encoder);
  }

  destroy(): void {
    this._freeReusableBuffers();
    if (this._encoder !== null) {
      getWasmModule()._wasm_release_encoder(this._encoder);
      this._encoder = null;
    }
    this._allocatedMemory = [];
    this._initialized = false;
  }

  dispose(): void {
    this.destroy();
  }

  private requireEncoder(): number {
    if (!this._initialized || this._encoder === null) {
      throw new Error('Encoder not initialized. Call init() first.');
    }
    return this._encoder;
  }

  private _allocateImageData(
    data: ImageData | Uint8Array,
    width: number,
    height: number,
    stride: number,
    label: string,
    reusableKey: ReusableBufferName | null = null,
  ): ImageAllocation {
    const module = getWasmModule();
    const hasImageDataConstructor = typeof ImageData !== 'undefined';

    let bytesPerPixel = width > 0 && stride > 0 ? Math.max(1, Math.floor(stride / width)) : 4;
    const pixelCount = width * height;

    if (data instanceof Uint8Array && data.length > 0 && (!stride || stride <= 0)) {
      if (data.length === pixelCount) {
        bytesPerPixel = 1;
      } else if (data.length === pixelCount * 3) {
        bytesPerPixel = 3;
      } else if (data.length === pixelCount * 8) {
        bytesPerPixel = 8;
      }
    } else if (hasImageDataConstructor && data instanceof ImageData) {
      bytesPerPixel = 4;
    }

    const unalignedStride = width * bytesPerPixel;
    const alignedStride = Math.ceil(unalignedStride / 64) * 64;
    const totalSize = alignedStride * height;
    const allocationSize = totalSize + 4_096;
    const dataPtr = reusableKey
      ? this._ensureReusableBuffer(reusableKey, allocationSize, `${label} image`).ptr
      : module._malloc(allocationSize);

    if (!dataPtr) {
      throw new Error(`Failed to allocate ${allocationSize} bytes for ${label} image`);
    }

    console.log(
      `[WASM] Allocated ${label} image: ${width}x${height}, stride=${alignedStride} (unaligned=${unalignedStride}), ptr=${dataPtr}`,
    );

    if (!reusableKey) {
      this._allocatedMemory.push(dataPtr);
    }

    const heap = new Uint8Array(module.HEAPU8.buffer);
    if (hasImageDataConstructor && data instanceof ImageData) {
      const src = new Uint8Array(data.data.buffer, data.data.byteOffset, data.data.byteLength);
      for (let y = 0; y < height; y += 1) {
        const srcStart = y * width * 4;
        const srcEnd = srcStart + unalignedStride;
        heap.set(src.subarray(srcStart, srcEnd), dataPtr + y * alignedStride);
      }
    } else if (data instanceof Uint8Array) {
      for (let y = 0; y < height; y += 1) {
        const srcStart = y * unalignedStride;
        const srcEnd = srcStart + unalignedStride;
        heap.set(data.subarray(srcStart, srcEnd), dataPtr + y * alignedStride);
      }
    } else {
      throw new Error(`Unsupported data type for ${label}: ${typeof data}`);
    }

    return { dataPtr, stride: alignedStride };
  }

  private _freeMemory(ptr: number): void {
    if (ptr) {
      getWasmModule()._free(ptr);
    }
    this._allocatedMemory = this._allocatedMemory.filter((allocatedPtr) => allocatedPtr !== ptr);
  }

  private _ensureReusableBuffer(name: ReusableBufferName, size: number, label: string): ReusableBuffer {
    const module = getWasmModule();
    const existing = this._reusableBuffers[name];
    if (existing && existing.capacity >= size) {
      return existing;
    }

    if (existing?.ptr) {
      module._free(existing.ptr);
    }

    const ptr = module._malloc(size);
    if (!ptr) {
      throw new Error(`Failed to allocate ${size} bytes for ${label}`);
    }

    const buffer = { ptr, capacity: size };
    this._reusableBuffers[name] = buffer;
    return buffer;
  }

  private _freeReusableBuffers(): void {
    const module = getWasmModule();
    const keys: ReusableBufferName[] = [
      'hdrIntentImage',
    ];

    for (const key of keys) {
      const buffer = this._reusableBuffers[key];
      if (buffer?.ptr) {
        module._free(buffer.ptr);
      }
      this._reusableBuffers[key] = null;
    }
  }

  private _checkResult(result: number, message: string): void {
    if (result === 0) {
      return;
    }

    const errorType =
      (
        {
          [-1]: 'null pointer error',
          [-2]: 'invalid format',
          [-3]: 'invalid intent',
          [-4]: 'memory allocation failed',
          [-5]: 'encode failed',
          [-6]: 'buffer too small',
        } as Record<number, string>
      )[result] ?? `unknown error code ${result}`;

    throw new Error(`${message}: ${errorType} - ${this.getErrorMessage()}`);
  }
}

export async function isAvailable(): Promise<boolean> {
  try {
    await loadWasmModule();
    return isWasmLoaded();
  } catch {
    return false;
  }
}

export function getStatus(): WasmStatus {
  return {
    loaded: _wasmLoaded,
    module: _wasmModule,
    error: _wasmLoadError,
  };
}

export function cleanup(): void {
  _wasmLoaded = false;
  _wasmModule = null;
  _wasmLoadError = null;
}
