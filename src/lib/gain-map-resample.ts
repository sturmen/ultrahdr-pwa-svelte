import { gainMapDimensions } from './gain-map-scale.ts';

/**
 * Resamples GMNet tile output (normalized INGM, before qmax and quantization)
 * straight into a quarter-size gain map, so no full-resolution map exists.
 *
 * Matches makebetterjpegs `resample_ingm_to_output`: each gain-map sample
 * reads the source position `(i + 0.5) * source / map - 0.5` with 2x2
 * bilinear interpolation, in the INGM domain. Tiles are blended with their
 * feather weights at the sample's lower-left source pixel.
 */
export type GainMapSampleAxis = {
  lower: Int32Array;
  upper: Int32Array;
  fraction: Float32Array;
};

export type GainMapAccumulator = {
  width: number;
  height: number;
  xAxis: GainMapSampleAxis;
  yAxis: GainMapSampleAxis;
  values: Float32Array;
  weights: Float32Array;
};

export type GainMapTileOutput = {
  /** Row-major INGM values covering `width x height` source pixels. */
  values: ArrayLike<number>;
  width: number;
  height: number;
  /** Source coordinate of `values[0]` (negative inside a reflected halo). */
  originX: number;
  originY: number;
  coreX: number;
  coreY: number;
  coreWidth: number;
  coreHeight: number;
  weightX: ArrayLike<number>;
  weightY: ArrayLike<number>;
};

export function buildGainMapSampleAxis(sourceLength: number, mapLength: number): GainMapSampleAxis {
  if (!Number.isInteger(sourceLength) || sourceLength <= 0 || !Number.isInteger(mapLength) || mapLength <= 0) {
    throw new RangeError(`Gain-map sample axis needs positive lengths, received ${sourceLength} -> ${mapLength}.`);
  }
  const lower = new Int32Array(mapLength);
  const upper = new Int32Array(mapLength);
  const fraction = new Float32Array(mapLength);
  const step = sourceLength / mapLength;
  for (let index = 0; index < mapLength; index += 1) {
    const position = Math.min(Math.max(((index + 0.5) * step) - 0.5, 0), sourceLength - 1);
    const floor = Math.floor(position);
    lower[index] = floor;
    upper[index] = Math.min(floor + 1, sourceLength - 1);
    fraction[index] = position - floor;
  }
  return { lower, upper, fraction };
}

export function createGainMapAccumulator(sourceWidth: number, sourceHeight: number): GainMapAccumulator {
  const { width, height } = gainMapDimensions(sourceWidth, sourceHeight);
  return {
    width,
    height,
    xAxis: buildGainMapSampleAxis(sourceWidth, width),
    yAxis: buildGainMapSampleAxis(sourceHeight, height),
    values: new Float32Array(width * height),
    weights: new Float32Array(width * height),
  };
}

function samplesInCore(axis: GainMapSampleAxis, coreStart: number, coreLength: number): number[] {
  const indices: number[] = [];
  const coreEnd = coreStart + coreLength;
  for (let index = 0; index < axis.lower.length; index += 1) {
    const lower = axis.lower[index]!;
    if (lower >= coreStart && lower < coreEnd) {
      indices.push(index);
    }
  }
  return indices;
}

function clampLocal(sourceCoordinate: number, origin: number, length: number): number {
  return Math.min(Math.max(sourceCoordinate - origin, 0), length - 1);
}

export function accumulateTileIntoGainMap(accumulator: GainMapAccumulator, tile: GainMapTileOutput): void {
  const { xAxis, yAxis } = accumulator;
  const columns = samplesInCore(xAxis, tile.coreX, tile.coreWidth);
  const rows = samplesInCore(yAxis, tile.coreY, tile.coreHeight);
  for (const gy of rows) {
    const y0 = clampLocal(yAxis.lower[gy]!, tile.originY, tile.height);
    const y1 = clampLocal(yAxis.upper[gy]!, tile.originY, tile.height);
    const dy = yAxis.fraction[gy]!;
    const weightY = Number(tile.weightY[yAxis.lower[gy]! - tile.coreY]);
    const row0 = y0 * tile.width;
    const row1 = y1 * tile.width;
    for (const gx of columns) {
      const x0 = clampLocal(xAxis.lower[gx]!, tile.originX, tile.width);
      const x1 = clampLocal(xAxis.upper[gx]!, tile.originX, tile.width);
      const dx = xAxis.fraction[gx]!;
      const top = (Number(tile.values[row0 + x0]) * (1 - dx)) + (Number(tile.values[row0 + x1]) * dx);
      const bottom = (Number(tile.values[row1 + x0]) * (1 - dx)) + (Number(tile.values[row1 + x1]) * dx);
      const weight = Number(tile.weightX[xAxis.lower[gx]! - tile.coreX]) * weightY;
      const target = (gy * accumulator.width) + gx;
      accumulator.values[target] += ((top * (1 - dy)) + (bottom * dy)) * weight;
      accumulator.weights[target] += weight;
    }
  }
}

/** The blended INGM value of one gain-map sample; 0 when no tile wrote it. */
export function readGainMapValue(accumulator: Pick<GainMapAccumulator, 'values' | 'weights'>, index: number): number {
  const weight = accumulator.weights[index]!;
  return weight > 0 ? accumulator.values[index]! / weight : 0;
}
