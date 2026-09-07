import { withMakeBetterJpegs } from './makebetterjpegs-runtime.ts';
import type { GainMapMetadata } from './gain-map-metadata.ts';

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

export async function assembleUltraHdr(
  base: Uint8Array,
  gainMap: Uint8Array,
  metadata: GainMapMetadata,
  exif: Uint8Array | null = null,
): Promise<Uint8Array<ArrayBuffer>> {
  return withMakeBetterJpegs('assemble-ultrahdr', engine => engine.assemble_ultrahdr(base, gainMap, JSON.stringify({
    gain_map_min: metadata.gainMapMin.map(Math.log2),
    gain_map_max: metadata.gainMapMax.map(Math.log2),
    gamma: metadata.gamma,
    base_offset: metadata.offsetSdr,
    alternate_offset: metadata.offsetHdr,
    base_hdr_headroom: Math.log2(metadata.hdrCapacityMin),
    alternate_hdr_headroom: Math.log2(metadata.hdrCapacityMax),
    use_base_color_space: true,
    backward_direction: false,
  }), exif ?? undefined) as Uint8Array<ArrayBuffer>);
}

type NativeMetadata = {
  gain_map_min: number[]; gain_map_max: number[]; gamma: number[];
  base_offset: number[]; alternate_offset: number[];
  base_hdr_headroom: number; alternate_hdr_headroom: number;
};

export async function isUltraHdr(bytes: Uint8Array): Promise<boolean> {
  return withMakeBetterJpegs('probe-ultrahdr', engine => engine.is_ultrahdr(bytes));
}

export async function extractUltraHdr(bytes: Uint8Array): Promise<{
  baseJpegBytes: Uint8Array<ArrayBuffer>;
  gainMapJpegBytes: Uint8Array<ArrayBuffer>;
  gainMapMetadata: GainMapMetadata;
  baseDimensions: { width: number; height: number };
}> {
  return withMakeBetterJpegs('extract-ultrahdr', engine => {
    const components = engine.extract_ultrahdr(bytes);
    try {
      const metadata = JSON.parse(components.metadata()) as NativeMetadata;
      return {
        baseJpegBytes: components.base_jpeg() as Uint8Array<ArrayBuffer>,
        gainMapJpegBytes: components.gain_map_jpeg() as Uint8Array<ArrayBuffer>,
        baseDimensions: { width: components.width, height: components.height },
        gainMapMetadata: {
          gainMapMin: metadata.gain_map_min.map(value => 2 ** value),
          gainMapMax: metadata.gain_map_max.map(value => 2 ** value),
          gamma: metadata.gamma,
          offsetSdr: metadata.base_offset,
          offsetHdr: metadata.alternate_offset,
          hdrCapacityMin: 2 ** metadata.base_hdr_headroom,
          hdrCapacityMax: 2 ** metadata.alternate_hdr_headroom,
        },
      };
    } finally {
      components.free();
    }
  });
}
