import { withMakeBetterJpegs } from './makebetterjpegs-runtime.ts';
import { decodeRaster } from './makebetterjpegs-codecs.ts';

export type RasterImageLike = ImageData | {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
  colorSpace?: PredefinedColorSpace;
};

type JimpBitmapImage = {
  bitmap: {
    data: Uint8Array;
    width: number;
    height: number;
  };
  rotate(options: number): unknown;
};

type JimpBitmapConstructor = new (options: {
  width: number;
  height: number;
  data: Uint8Array;
}) => JimpBitmapImage;

type JimpModuleLike = {
  Jimp: JimpBitmapConstructor;
};

let jimpModulePromise: Promise<JimpModuleLike> | null = null;

async function loadJimpModule(): Promise<JimpModuleLike> {
  if (!jimpModulePromise) {
    jimpModulePromise = import('jimp') as Promise<JimpModuleLike>;
  }
  return jimpModulePromise;
}

function normalizeImageData(imageData: RasterImageLike): ImageData {
  if (typeof ImageData === 'undefined') {
    throw new Error('ImageData is not supported in this environment');
  }
  if (imageData instanceof ImageData) {
    return imageData;
  }
  return new ImageData(
    new Uint8ClampedArray(imageData.data),
    imageData.width,
    imageData.height,
    imageData.colorSpace ? { colorSpace: imageData.colorSpace } : undefined,
  );
}

function normalizeRotation(degrees: number): number {
  return ((Math.round(Number(degrees) || 0) % 360) + 360) % 360;
}

function normalizeDimensions(
  imageData: ImageData,
  targetWidth: number,
  targetHeight: number,
): { width: number; height: number } {
  return {
    width: Math.max(1, Math.floor(Number(targetWidth) || imageData.width || 1)),
    height: Math.max(1, Math.floor(Number(targetHeight) || imageData.height || 1)),
  };
}

async function transformRaster(source: ImageData, width: number, height: number, rotation: number): Promise<ImageData> {
  return withMakeBetterJpegs(rotation === 0 ? 'resize-raster' : 'rotate-raster', engine => {
    const raster = engine.transform_raster(new Uint8Array(source.data.buffer, source.data.byteOffset, source.data.byteLength),
      source.width, source.height, width, height, rotation);
    try {
      const data = raster.rgba();
      return new ImageData(new Uint8ClampedArray(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength),
        raster.width, raster.height, { colorSpace: source.colorSpace });
    } finally {
      raster.free();
    }
  });
}

function toJimpImage(imageData: ImageData, JimpBitmap: JimpBitmapConstructor): JimpBitmapImage {
  return new JimpBitmap({
    width: imageData.width,
    height: imageData.height,
    data: new Uint8Array(imageData.data),
  });
}

function fromJimpImage(image: JimpBitmapImage, colorSpace?: PredefinedColorSpace): ImageData {
  return new ImageData(
    new Uint8ClampedArray(image.bitmap.data),
    image.bitmap.width,
    image.bitmap.height,
    colorSpace ? { colorSpace } : undefined,
  );
}

export async function decodeRasterBuffer(
  bytes: Uint8Array,
  colorSpace?: PredefinedColorSpace,
): Promise<ImageData> {
  const { width, height, data } = await decodeRaster(bytes);
  return new ImageData(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
    width, height, colorSpace ? { colorSpace } : undefined);
}

export async function resizeRasterImage(
  imageData: RasterImageLike,
  targetWidth: number,
  targetHeight: number,
): Promise<ImageData> {
  const normalized = normalizeImageData(imageData);
  const { width, height } = normalizeDimensions(normalized, targetWidth, targetHeight);
  if (normalized.width === width && normalized.height === height) {
    return normalized;
  }

  return transformRaster(normalized, width, height, 0);
}

export async function rotateRasterImage(
  imageData: RasterImageLike,
  degrees: number,
): Promise<ImageData> {
  const normalized = normalizeImageData(imageData);
  const rotation = normalizeRotation(degrees);
  if (rotation === 0) {
    return normalized;
  }
  if (rotation === 90 || rotation === 180 || rotation === 270) {
    return transformRaster(normalized, normalized.width, normalized.height, rotation);
  }

  const jimpModule = await loadJimpModule();
  const image = toJimpImage(normalized, jimpModule.Jimp as unknown as JimpBitmapConstructor);
  // Existing pipeline semantics treat positive degrees as clockwise.
  image.rotate((360 - rotation) % 360);
  return fromJimpImage(image, normalized.colorSpace);
}
