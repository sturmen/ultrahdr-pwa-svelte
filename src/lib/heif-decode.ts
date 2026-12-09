import type { Raster } from '@makebetterjpegs/engine';
import { withMakeBetterJpegs } from './makebetterjpegs-runtime.ts';
import type { DecodedRasterImage } from './processing-types.ts';

/** HEIF decode inside the makebetterjpegs WASM module (its bundled libheif). */
export interface DecodedRgba16Image {
  /** Little-endian RGBA16, tightly packed. */
  data: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
  strideBytes: number;
  bitsPerPixel: number;
}

function toDecodedRaster(raster: Raster): DecodedRasterImage {
  try {
    // wasm-bindgen returns one JS-owned copy.
    return {
      data: raster.rgba() as Uint8Array<ArrayBuffer>,
      width: raster.width,
      height: raster.height,
      strideBytes: raster.width * 4,
      pixelFormat: 'rgba8',
      bitDepth: 8,
    };
  } finally {
    raster.free();
  }
}

export async function decodeHeifPrimary(bytes: Uint8Array): Promise<DecodedRasterImage> {
  return withMakeBetterJpegs('decode-heif', engine => toDecodedRaster(engine.decode_heif(bytes)));
}

/** The gain map of a gain-map HEIF, or `null` if it has none. */
export async function decodeHeifGainMap(bytes: Uint8Array): Promise<DecodedRasterImage | null> {
  return withMakeBetterJpegs('decode-heif-gain-map', engine => {
    const raster = engine.decode_heif_gain_map(bytes);
    return raster ? toDecodedRaster(raster) : null;
  });
}

/** The primary image's embedded thumbnail, else the primary image. */
export async function decodeHeifPreview(bytes: Uint8Array): Promise<DecodedRasterImage> {
  return withMakeBetterJpegs('decode-heif-preview', engine => toDecodedRaster(engine.decode_heif_preview(bytes)));
}

export async function decodeHeifPrimaryRgba16(bytes: Uint8Array): Promise<DecodedRgba16Image> {
  return withMakeBetterJpegs('decode-heif-rgba16', engine => {
    const image = engine.decode_heif_rgba16(bytes);
    try {
      return {
        data: image.rgba16() as Uint8Array<ArrayBuffer>,
        width: image.width,
        height: image.height,
        strideBytes: image.width * 8,
        bitsPerPixel: image.bits_per_pixel,
      };
    } finally {
      image.free();
    }
  });
}
