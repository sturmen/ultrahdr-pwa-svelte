import {
  ensureMakeBetterJpegsLoaded,
  resetMakeBetterJpegsRuntime,
  withMakeBetterJpegs,
} from './makebetterjpegs-runtime.ts';
import { decodeRaster } from './makebetterjpegs-codecs.ts';

// Keep the existing host API while the Rust dependency owns JPEG coding.
export type JpegliEncodeOptions = {
  onProgress?: (progress: number, metadata?: Record<string, unknown>) => void;
  chunkRows?: number;
  inputMode?: string;
  iccProfile?: Uint8Array;
};
export type DecodedJpegliImage = {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
};
type RgbaLike = { width: number; height: number; data: Uint8Array | Uint8ClampedArray };

export const ensureJpegliLoaded = ensureMakeBetterJpegsLoaded;
export const resetJpegliBootstrapState = resetMakeBetterJpegsRuntime;
export const __resetJpegliWasmModuleForTests = resetMakeBetterJpegsRuntime;

export async function bootstrapJpegliRuntime(options: { resetBeforeLoad?: boolean } = {}): Promise<{ ready: true }> {
  if (options.resetBeforeLoad) resetMakeBetterJpegsRuntime();
  await ensureMakeBetterJpegsLoaded();
  return { ready: true };
}

export async function encodeJpegli(
  imageData: RgbaLike,
  quality = 95,
  options: JpegliEncodeOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const { width, height, data } = imageData;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
      || width > 65535 || height > 65535 || data.length !== width * height * 4) {
    throw new Error('JPEG pixel data does not match valid dimensions');
  }
  const report = (rows: number, complete = false): void => {
    try {
      options.onProgress?.(complete ? 100 : Math.min(99, Math.floor(rows / height * 100)), {
        jpegliRowsEncoded: rows,
        jpegliTotalRows: height,
        jpegliChunkRows: Math.min(16, height),
      });
    } catch (error) {
      console.warn('JPEG progress observer failed', error);
    }
  };
  report(0);
  return withMakeBetterJpegs('encode-jpeg', async engine => {
    const bytes = await engine.encode_jpeg(
      width, height, Number.isFinite(Number(quality)) ? Math.max(1, Math.min(100, Math.floor(Number(quality)))) : 95,
      options.inputMode === 'grayscale',
      (row: number, output: Uint8Array) => {
        output.set(data.subarray(row * width * 4, row * width * 4 + output.length));
        report(row + output.length / (width * 4));
      },
      options.iccProfile,
    );
    report(height, true);
    // wasm-bindgen copies Vec output into a new, non-shared JS buffer.
    return bytes as Uint8Array<ArrayBuffer>;
  });
}

export async function decodeJpegli(input: Uint8Array | ArrayBuffer): Promise<DecodedJpegliImage> {
  const { width, height, data } = await decodeRaster(input instanceof Uint8Array ? input : new Uint8Array(input));
  return { width, height, data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength) };
}
