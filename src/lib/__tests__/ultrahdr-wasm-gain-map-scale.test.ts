import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMakeBetterJpegsAssets } from '../../test/makebetterjpegs-assets.ts';

/** Reads [width, height] from the first SOF segment of a well-formed JPEG. */
const jpegSize = (jpeg: Uint8Array): [number, number] => {
  for (let i = 2; i + 9 < jpeg.length; i += 2 + (jpeg[i + 2] << 8 | jpeg[i + 3])) {
    const marker = jpeg[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return [jpeg[i + 7] << 8 | jpeg[i + 8], jpeg[i + 5] << 8 | jpeg[i + 6]];
    }
  }
  throw new Error('JPEG has no SOF segment');
};

/** PQ-coded rgba1010102 gradient: R/G/B ramp across the frame. */
function pqGradient(width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  const view = new DataView(out.buffer);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const r = 200 + Math.round((x / width) * 600);
      const g = 200 + Math.round((y / height) * 600);
      const b = 300;
      view.setUint32((y * width + x) * 4, (r | (g << 10) | (b << 20) | (3 << 30)) >>> 0, true);
    }
  }
  return out;
}

// libultrahdr (kMapDimensionScaleFactorAndroidDefault = 4) truncates:
// gain map dimension = floor(dimension / 4). Sizes that are not multiples of 4
// pin the rounding rule.
const EXPECTED_SCALE_FACTOR = 4;
const SIZES: Array<[number, number]> = [[128, 96], [130, 97]];

describe('real libultrahdr wasm HDR-intent encode', () => {
  beforeEach(() => {
    vi.resetModules();
    installMakeBetterJpegsAssets();
    const stubbed = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes('/assets/ultrahdr_wasm.wasm')) {
        return new Response(readFileSync('public/assets/ultrahdr_wasm.wasm'));
      }
      return stubbed(input);
    }));
    const source = readFileSync('public/assets/ultrahdr_wasm.js', 'utf8');
    vi.stubGlobal('UHDREncoderModule', new Function('require', '__dirname', `${source}\nreturn UHDREncoderModule;`)(createRequire(import.meta.url), 'public/assets'));
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each(SIZES)('writes a floor(w/4) x floor(h/4) gain map for a %ix%i image', async (width, height) => {
    const { UHDREncoder } = await import('../ultrahdr-wasm.ts');
    const { extractUltraHdr } = await import('../makebetterjpegs-codecs.ts');
    const encoder = new UHDREncoder();
    await encoder.init();
    try {
      encoder.setHDRIntentImage(pqGradient(width, height), width, height);
      encoder.encode(90);
      const output = encoder.getEncodedData();
      expect(output).not.toBeNull();
      const { baseJpegBytes, gainMapJpegBytes } = await extractUltraHdr(output!);
      expect(jpegSize(baseJpegBytes)).toEqual([width, height]);
      expect(jpegSize(gainMapJpegBytes)).toEqual([
        Math.floor(width / EXPECTED_SCALE_FACTOR),
        Math.floor(height / EXPECTED_SCALE_FACTOR),
      ]);
    } finally {
      encoder.destroy();
    }
  }, 60000);
});
