import { describe, expect, it } from 'vitest';
import {
  accumulateTileIntoGainMap,
  buildGainMapSampleAxis,
  createGainMapAccumulator,
  readGainMapValue,
  type GainMapTileOutput,
} from '../gain-map-resample.ts';

// Reference: makebetterjpegs gmnet.rs resample_ingm_to_output. Each gain-map
// sample reads the source position (x + 0.5) * source / map - 0.5 bilinearly.
function referenceSamplePosition(index: number, sourceLength: number, mapLength: number): number {
  return Math.min(Math.max((index + 0.5) * sourceLength / mapLength - 0.5, 0), sourceLength - 1);
}

function featherFree(length: number): Float32Array {
  return new Float32Array(length).fill(1);
}

function rampTile(options: {
  sourceWidth: number;
  originX: number;
  originY: number;
  width: number;
  height: number;
  coreX: number;
  coreY: number;
  coreWidth: number;
  coreHeight: number;
  value: (x: number, y: number) => number;
  weightX?: Float32Array;
  weightY?: Float32Array;
}): GainMapTileOutput {
  const values = new Float32Array(options.width * options.height);
  for (let y = 0; y < options.height; y += 1) {
    for (let x = 0; x < options.width; x += 1) {
      values[(y * options.width) + x] = options.value(options.originX + x, options.originY + y);
    }
  }
  return {
    values,
    width: options.width,
    height: options.height,
    originX: options.originX,
    originY: options.originY,
    coreX: options.coreX,
    coreY: options.coreY,
    coreWidth: options.coreWidth,
    coreHeight: options.coreHeight,
    weightX: options.weightX ?? featherFree(options.coreWidth),
    weightY: options.weightY ?? featherFree(options.coreHeight),
  };
}

describe('buildGainMapSampleAxis', () => {
  it('places each sample at the library half-pixel position', () => {
    for (const [sourceLength, mapLength] of [[8, 2], [5, 2], [4093, 1024], [2729, 683], [1, 1], [2, 1], [6, 2]]) {
      const axis = buildGainMapSampleAxis(sourceLength, mapLength);
      expect(axis.lower.length).toBe(mapLength);
      for (let index = 0; index < mapLength; index += 1) {
        const position = referenceSamplePosition(index, sourceLength, mapLength);
        const lower = Math.floor(position);
        expect(axis.lower[index]).toBe(lower);
        expect(axis.upper[index]).toBe(Math.min(lower + 1, sourceLength - 1));
        expect(axis.fraction[index]).toBeCloseTo(position - lower, 5);
      }
    }
  });

  it('samples the centre of each 4-pixel block when the source is a multiple of four', () => {
    const axis = buildGainMapSampleAxis(8, 2);
    expect(Array.from(axis.lower)).toEqual([1, 5]);
    expect(Array.from(axis.upper)).toEqual([2, 6]);
    expect(Array.from(axis.fraction)).toEqual([0.5, 0.5]);
  });

  it('rejects empty axes', () => {
    expect(() => buildGainMapSampleAxis(0, 1)).toThrow();
    expect(() => buildGainMapSampleAxis(4, 0)).toThrow();
  });
});

describe('accumulateTileIntoGainMap', () => {
  it('allocates quarter-size accumulators for the source dimensions', () => {
    const accumulator = createGainMapAccumulator(4093, 2729);
    expect(accumulator.width).toBe(1024);
    expect(accumulator.height).toBe(683);
    expect(accumulator.values.length).toBe(1024 * 683);
    expect(accumulator.weights.length).toBe(1024 * 683);
  });

  it('bilinearly samples a single full-image tile at the library positions', () => {
    const sourceWidth = 10;
    const sourceHeight = 7;
    const value = (x: number, y: number) => ((x * 3) + (y * y)) / 100;
    const accumulator = createGainMapAccumulator(sourceWidth, sourceHeight);
    accumulateTileIntoGainMap(accumulator, rampTile({
      sourceWidth,
      originX: 0,
      originY: 0,
      width: sourceWidth,
      height: sourceHeight,
      coreX: 0,
      coreY: 0,
      coreWidth: sourceWidth,
      coreHeight: sourceHeight,
      value,
    }));
    expect(accumulator.width).toBe(3);
    expect(accumulator.height).toBe(2);
    for (let gy = 0; gy < accumulator.height; gy += 1) {
      for (let gx = 0; gx < accumulator.width; gx += 1) {
        const sx = referenceSamplePosition(gx, sourceWidth, accumulator.width);
        const sy = referenceSamplePosition(gy, sourceHeight, accumulator.height);
        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const x1 = Math.min(x0 + 1, sourceWidth - 1);
        const y1 = Math.min(y0 + 1, sourceHeight - 1);
        const dx = sx - x0;
        const dy = sy - y0;
        const top = (value(x0, y0) * (1 - dx)) + (value(x1, y0) * dx);
        const bottom = (value(x0, y1) * (1 - dx)) + (value(x1, y1) * dx);
        const expected = (top * (1 - dy)) + (bottom * dy);
        expect(readGainMapValue(accumulator, (gy * accumulator.width) + gx)).toBeCloseTo(expected, 6);
      }
    }
  });

  it('gives the same map from halo tiles as from one tile, including overlapping feathered cores', () => {
    const sourceWidth = 37;
    const sourceHeight = 23;
    const halo = 4;
    const core = 8;
    const value = (x: number, y: number) => ((x * 0.02) + (y * 0.01)) % 1;
    const whole = createGainMapAccumulator(sourceWidth, sourceHeight);
    accumulateTileIntoGainMap(whole, rampTile({
      sourceWidth, originX: 0, originY: 0, width: sourceWidth, height: sourceHeight,
      coreX: 0, coreY: 0, coreWidth: sourceWidth, coreHeight: sourceHeight, value,
    }));

    const tiled = createGainMapAccumulator(sourceWidth, sourceHeight);
    // Last start overlaps the previous core, as buildTileStarts does.
    const starts = (length: number) => {
      const result = [];
      for (let start = 0; start + core < length; start += core) result.push(start);
      result.push(length - core);
      return result;
    };
    const feather = (length: number, atStart: boolean, atEnd: boolean) => {
      const weights = new Float32Array(length);
      for (let index = 0; index < length; index += 1) {
        let weight = 1;
        if (!atStart && index < halo) weight = Math.min(weight, (index + 1) / (halo + 1));
        if (!atEnd && index >= length - halo) weight = Math.min(weight, (length - index) / (halo + 1));
        weights[index] = weight;
      }
      return weights;
    };
    for (const coreY of starts(sourceHeight)) {
      for (const coreX of starts(sourceWidth)) {
        accumulateTileIntoGainMap(tiled, rampTile({
          sourceWidth,
          originX: coreX - halo,
          originY: coreY - halo,
          width: core + (halo * 2),
          height: core + (halo * 2),
          coreX,
          coreY,
          coreWidth: core,
          coreHeight: core,
          value,
          weightX: feather(core, coreX === 0, coreX + core >= sourceWidth),
          weightY: feather(core, coreY === 0, coreY + core >= sourceHeight),
        }));
      }
    }
    for (let index = 0; index < whole.values.length; index += 1) {
      expect(tiled.weights[index]).toBeGreaterThan(0);
      expect(readGainMapValue(tiled, index)).toBeCloseTo(readGainMapValue(whole, index), 6);
    }
  });

  it('clamps the bilinear neighbour to the tile when a tile has no halo', () => {
    const accumulator = createGainMapAccumulator(8, 4);
    accumulateTileIntoGainMap(accumulator, rampTile({
      sourceWidth: 8, originX: 0, originY: 0, width: 2, height: 4,
      coreX: 0, coreY: 0, coreWidth: 2, coreHeight: 4, value: (x) => x / 10,
    }));
    // Sample x = 1.5 needs source x = 2, which this tile lacks; it uses x = 1.
    expect(readGainMapValue(accumulator, 0)).toBeCloseTo(0.1, 6);
    expect(accumulator.weights[1]).toBe(0);
  });

  it('leaves unwritten samples at zero', () => {
    const accumulator = createGainMapAccumulator(8, 8);
    expect(readGainMapValue(accumulator, 0)).toBe(0);
  });
});
