import { decodeRaster } from './makebetterjpegs-codecs.ts';
import type { DecodedRasterImage } from './processing-types.ts';

/**
 * Processes a TIFF file and converts it to decoded RGBA raster bytes.
 */
export async function processTiff(file: Blob): Promise<DecodedRasterImage> {
  const { data, width, height } = await decodeRaster(new Uint8Array(await file.arrayBuffer()));

  return {
    data,
    width,
    height,
    strideBytes: width * 4,
    pixelFormat: 'rgba8',
    bitDepth: 8,
  };
}
