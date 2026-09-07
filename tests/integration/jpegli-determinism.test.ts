import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMakeBetterJpegsAssets } from '../../src/test/makebetterjpegs-assets.ts';
import { decodeJpegli, encodeJpegli, resetJpegliBootstrapState } from '../../src/lib/jpegli-decoder.ts';

describe('makebetterjpegs JPEG determinism integration', () => {
  beforeEach(() => {
    resetJpegliBootstrapState();
    installMakeBetterJpegsAssets();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('preserves fixture dimensions and deterministic output across row chunk options', async () => {
    const source = await decodeJpegli(readFileSync('fixtures/test_sdr2.jpg'));
    const progress: number[] = [];
    const first = await encodeJpegli(source, 93, { chunkRows: 1, onProgress: value => progress.push(value) });
    const second = await encodeJpegli(source, 93, { chunkRows: 64 });
    expect(Buffer.compare(first, second)).toBe(0);
    expect(progress.length).toBeGreaterThan(2);
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(100);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    const decoded = await decodeJpegli(first);
    expect([decoded.width, decoded.height]).toEqual([source.width, source.height]);
  }, 180000);
});
