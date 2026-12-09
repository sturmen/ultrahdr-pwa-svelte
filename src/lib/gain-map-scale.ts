/**
 * Every gain map the app creates is one quarter of the base image in each
 * dimension, rounded up: libultrahdr's kMapDimensionScaleFactorAndroidDefault,
 * and the makebetterjpegs library's GAIN_MAP_SCALE (`width.div_ceil(4)`).
 * Gain maps preserved from the input keep their own size.
 */
export const GAIN_MAP_SCALE_FACTOR = 4;

function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(`Gain-map ${name} source dimension must be a positive integer, received ${value}.`);
  }
}

export function gainMapDimensions(width: number, height: number): { width: number; height: number } {
  assertPositiveInteger('width', width);
  assertPositiveInteger('height', height);
  return {
    width: Math.ceil(width / GAIN_MAP_SCALE_FACTOR),
    height: Math.ceil(height / GAIN_MAP_SCALE_FACTOR),
  };
}
