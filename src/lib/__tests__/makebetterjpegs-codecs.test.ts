// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { initSync, encode_jpeg, decode_raster, extract_ultrahdr, assemble_ultrahdr } from '../../../engine/pkg/makebetterjpegs.js';

describe('makebetterjpegs real WASM codec contract', () => {
  beforeAll(async () => {
    initSync({ module: await readFile('engine/pkg/makebetterjpegs_bg.wasm') });
  });

  it('waits for asynchronous row producers before consuming pixels', async () => {
    const jpeg = await encode_jpeg(8, 8, 95, false, async (_row: number, output: Uint8Array) => {
      await Promise.resolve();
      output.fill(255);
    });
    const raster = decode_raster(jpeg);
    try { expect(raster.rgba()[0]).toBeGreaterThan(250); }
    finally { raster.free(); }
  });

  it('encodes RGBA by bounded row requests and decodes without canvas', async () => {
    const width = 32;
    const height = 257;
    const requests: number[] = [];
    const jpeg = await encode_jpeg(width, height, 95, false, (row: number, output: Uint8Array) => {
      requests.push(output.length);
      expect(row).toBeGreaterThanOrEqual(0);
      expect(row).toBeLessThan(height);
      for (let i = 0; i < output.length; i += 4) output.set([190, 100, 30, 255], i);
    });
    expect(Math.max(...requests)).toBeLessThanOrEqual(width * 4 * 16);
    expect(requests.reduce((a, b) => a + b, 0)).toBe(width * height * 4);
    const raster = decode_raster(jpeg);
    try {
      expect([raster.width, raster.height]).toEqual([width, height]);
      const pixels = raster.rgba();
      expect(pixels.length).toBe(width * height * 4);
      expect(pixels[0]).toBeCloseTo(190, -1);
      expect(pixels[3]).toBe(255);
    } finally {
      raster.free();
    }
  });

  it('rejects invalid dimensions and propagates row callback failures', async () => {
    await expect(encode_jpeg(0, 1, 95, false, () => {})).rejects.toThrow(/dimension/i);
    await expect(encode_jpeg(1, 1, 95, false, () => { throw new Error('cancelled'); })).rejects.toThrow(/cancelled/);
    expect(() => decode_raster(new Uint8Array())).toThrow();
  });

  it('preserves every scan when assembling progressive JPEG components', async () => {
    const base = await encode_jpeg(32, 17, 95, false, (row: number, bytes: Uint8Array) => {
      for (let i = 0; i < bytes.length; i += 4) bytes.set([(i + row) % 256, 91, 182, 255], i);
    });
    const gain = await encode_jpeg(16, 8, 95, true, (_row: number, bytes: Uint8Array) => bytes.fill(128));
    const source = extract_ultrahdr(new Uint8Array(await readFile('fixtures/test_hdr_jpeg_gainmap.jpg')));
    try {
      const output = assemble_ultrahdr(base, gain, source.metadata(), undefined);
      const components = extract_ultrahdr(output);
      try {
        const before = decode_raster(base);
        const after = decode_raster(components.base_jpeg());
        try { expect(after.rgba()).toEqual(before.rgba()); }
        finally { before.free(); after.free(); }
      } finally { components.free(); }
    } finally { source.free(); }
  });

  it('round trips preserved JPEG components and imported headroom', async () => {
    const bytes = new Uint8Array(await readFile('fixtures/test_hdr_jpeg_gainmap.jpg'));
    const source = extract_ultrahdr(bytes);
    try {
      const metadata = source.metadata();
      const base = source.base_jpeg();
      const gainMap = source.gain_map_jpeg();
      const output = assemble_ultrahdr(base, gainMap, metadata, undefined);
      const result = extract_ultrahdr(output);
      try {
        // ISO/XMP serialization uses rational/fixed decimal values, so the
        // observable metadata contract permits sub-microstop rounding.
        const expected = JSON.parse(metadata) as Record<string, number | number[] | boolean>;
        const actual = JSON.parse(result.metadata()) as typeof expected;
        for (const [key, value] of Object.entries(expected)) {
          if (Array.isArray(value)) value.forEach((channel, i) => expect((actual[key] as number[])[i]).toBeCloseTo(channel, 5));
          else if (typeof value === 'number') expect(actual[key]).toBeCloseTo(value, 5);
          else expect(actual[key]).toBe(value);
        }
        expect([result.width, result.height]).toEqual([source.width, source.height]);
        const decoded = decode_raster(result.base_jpeg());
        const original = decode_raster(base);
        try {
          expect(createHash('sha256').update(decoded.rgba()).digest('hex'))
            .toBe(createHash('sha256').update(original.rgba()).digest('hex'));
        }
        finally { decoded.free(); original.free(); }
      } finally { result.free(); }
    } finally { source.free(); }
  });
});
