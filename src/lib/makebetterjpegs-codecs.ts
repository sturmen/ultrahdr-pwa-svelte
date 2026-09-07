import { withMakeBetterJpegs } from './makebetterjpegs-runtime.ts';

export async function decodeRaster(bytes: Uint8Array): Promise<{
  width: number; height: number; data: Uint8Array<ArrayBuffer>;
}> {
  return withMakeBetterJpegs('decode-raster', engine => {
    const raster = engine.decode_raster(bytes);
    try {
      // wasm-bindgen returns one JS-owned copy; callers can reuse its buffer.
      return { width: raster.width, height: raster.height, data: raster.rgba() as Uint8Array<ArrayBuffer> };
    } finally {
      raster.free();
    }
  });
}
