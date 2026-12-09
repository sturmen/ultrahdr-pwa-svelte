import { describe, expect, it } from 'vitest';
import { GAIN_MAP_SCALE_FACTOR, gainMapDimensions } from '../gain-map-scale.ts';

describe('gain-map scale', () => {
  it('uses libultrahdr kMapDimensionScaleFactorAndroidDefault (4)', () => {
    expect(GAIN_MAP_SCALE_FACTOR).toBe(4);
  });

  it('is one quarter of the base image in each dimension', () => {
    expect(gainMapDimensions(1920, 1080)).toEqual({ width: 480, height: 270 });
  });

  it('rounds partial blocks up like the Rust library (width.div_ceil(4))', () => {
    expect(gainMapDimensions(4093, 2729)).toEqual({ width: 1024, height: 683 });
    expect(gainMapDimensions(5, 5)).toEqual({ width: 2, height: 2 });
    expect(gainMapDimensions(4472, 7952)).toEqual({ width: 1118, height: 1988 });
  });

  it('keeps at least one sample for images smaller than one block', () => {
    expect(gainMapDimensions(1, 1)).toEqual({ width: 1, height: 1 });
    expect(gainMapDimensions(3, 4)).toEqual({ width: 1, height: 1 });
  });

  it('rejects dimensions that are not positive integers', () => {
    for (const [width, height] of [[0, 4], [4, 0], [-4, 4], [4.5, 4], [Number.NaN, 4], [4, Number.POSITIVE_INFINITY]]) {
      expect(() => gainMapDimensions(width, height)).toThrow(/positive integer/);
    }
  });
});
