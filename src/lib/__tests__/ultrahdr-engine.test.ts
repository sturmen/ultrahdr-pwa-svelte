import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMakeBetterJpegsAssets } from '../../test/makebetterjpegs-assets.ts';
import { buildGainMapMetadata } from '../gain-map-metadata.ts';

const digest = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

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

// MPF lists a 1620x1080 full-HD thumbnail (MPImage2) before the hdrgm-tagged
// 3008x2006 gain map (MPImage3); EXIF orientation 6/8 rotates both on output.
// Headroom is each MPImage3's hdrgm:HDRCapacityMax (log2).
const SIGMA_FIXTURES = [
  ['fixtures/test_sigma_bf_with_gain_map.JPG', [3008, 2006], 1.82854],
  ['fixtures/test_sigma_bf_with_gain_map_90cw.JPG', [2006, 3008], 1.96198],
  ['fixtures/test_sigma_bf_with_gain_map_270cw.JPG', [2006, 3008], 1.79157],
] as const;

describe('Ultra HDR dependency adapter', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    vi.stubGlobal('__ultrahdrDiagnosticsRecorder', undefined);
    installMakeBetterJpegsAssets();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('probes real and malformed inputs without returning compressed payload copies', async () => {
    const { isUltraHdr } = await import('../makebetterjpegs-codecs.ts');
    expect(await isUltraHdr(new Uint8Array())).toBe(false);
    expect(await isUltraHdr(readFileSync('fixtures/test_hdr_jpeg_gainmap.jpg'))).toBe(true);
  });

  it('preserves compressed components and linear gain-map metadata without retaining a heap', async () => {
    const { assembleUltraHdr, extractUltraHdr } = await import('../makebetterjpegs-codecs.ts');
    const { decodeJpegli } = await import('../jpegli-decoder.ts');
    const source = await extractUltraHdr(readFileSync('fixtures/test_hdr_jpeg_gainmap.jpg'));
    const metadata = { ...buildGainMapMetadata(8), gainMapMin: [0.5, 0.5, 0.5], gamma: [1.1, 1.1, 1.1] };
    const output = await assembleUltraHdr(source.baseJpegBytes, source.gainMapJpegBytes, metadata);
    const result = await extractUltraHdr(output);
    expect(result.gainMapMetadata.gainMapMin[0]).toBeCloseTo(0.5, 5);
    expect(result.gainMapMetadata.gainMapMax[0]).toBeCloseTo(8, 5);
    expect(result.gainMapMetadata.gamma[0]).toBeCloseTo(1.1, 5);
    expect(result.gainMapMetadata.hdrCapacityMax).toBeCloseTo(8, 5);
    expect(digest((await decodeJpegli(result.baseJpegBytes)).data))
      .toBe(digest((await decodeJpegli(source.baseJpegBytes)).data));
    const { getRecordedDiagnosticsEvents } = await import('../diagnostics-events.ts');
    expect(getRecordedDiagnosticsEvents().filter(event => event.name === 'makebetterjpegs-instance-released')).toHaveLength(5);
  });

  it('normalizes retained EXIF orientation and omits EXIF when absent', async () => {
    const { assembleUltraHdr, extractUltraHdr } = await import('../makebetterjpegs-codecs.ts');
    const { extractExifPayloadFromJpeg, extractExifOrientation } = await import('../exif-utils.js');
    const source = await extractUltraHdr(readFileSync('fixtures/test_hdr_jpeg_gainmap.jpg'));
    const exif = new Uint8Array([69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0]);
    const output = await assembleUltraHdr(source.baseJpegBytes, source.gainMapJpegBytes, source.gainMapMetadata, exif);
    expect(extractExifOrientation(extractExifPayloadFromJpeg(output)!)).toBe(1);
    const stripped = await assembleUltraHdr(source.baseJpegBytes, source.gainMapJpegBytes, source.gainMapMetadata);
    expect(extractExifPayloadFromJpeg(stripped)).toBeNull();
  });

  it('rejects invalid components and metadata with failure diagnostics', async () => {
    const { assembleUltraHdr, extractUltraHdr } = await import('../makebetterjpegs-codecs.ts');
    await expect(extractUltraHdr(new Uint8Array())).rejects.toThrow();
    await expect(assembleUltraHdr(new Uint8Array(), new Uint8Array(), buildGainMapMetadata())).rejects.toThrow();
    const source = await extractUltraHdr(readFileSync('fixtures/test_hdr_jpeg_gainmap.jpg'));
    await expect(assembleUltraHdr(source.baseJpegBytes, source.gainMapJpegBytes,
      { ...buildGainMapMetadata(), gamma: [0, 0, 0] })).rejects.toThrow(/metadata/i);
    const { getRecordedDiagnosticsEvents } = await import('../diagnostics-events.ts');
    expect(getRecordedDiagnosticsEvents().some(event => event.name === 'makebetterjpegs-operation-failed')).toBe(true);
  });

  it('rejects a version-only gain-map stub instead of preserving fabricated neutral metadata', async () => {
    const { assembleUltraHdr, extractUltraHdr, isUltraHdr } = await import('../makebetterjpegs-codecs.ts');
    const source = await extractUltraHdr(readFileSync('fixtures/test_hdr_jpeg_gainmap.jpg'));
    const output = await assembleUltraHdr(source.baseJpegBytes, source.gainMapJpegBytes, source.gainMapMetadata);
    // Equal-length substitutions keep MPF offsets and both JPEG images intact.
    const stub = Buffer.from(Buffer.from(output).toString('latin1')
      .replaceAll('hdrgm:GainMapMax', 'hdrgm:XainMapMax')
      .replaceAll('hdrgm:HDRCapacityMax', 'hdrgm:XDRCapacityMax')
      .replaceAll('urn:iso:std:iso:ts:21496', 'xrn:iso:std:iso:ts:21496'), 'latin1');
    expect(await isUltraHdr(stub)).toBe(true);
    await expect(extractUltraHdr(stub).then(() => undefined)).rejects.toThrow(/metadata/i);
  });

  it('preserves explicitly encoded zero-boost parameters', async () => {
    const { assembleUltraHdr, extractUltraHdr } = await import('../makebetterjpegs-codecs.ts');
    const source = await extractUltraHdr(readFileSync('fixtures/test_hdr_jpeg_gainmap.jpg'));
    const metadata = { ...buildGainMapMetadata(1), offsetSdr: [0.125, 0.125, 0.125] };
    const output = await assembleUltraHdr(source.baseJpegBytes, source.gainMapJpegBytes, metadata);
    expect((await extractUltraHdr(output)).gainMapMetadata).toMatchObject({
      gainMapMax: [1, 1, 1], hdrCapacityMax: 1, offsetSdr: [0.125, 0.125, 0.125],
    });
  });

  it('assembles the processing pipeline output without loading the native HDR encoder', async () => {
    const { compressImages } = await import('../processing-core.ts');
    const data = new ImageData(new Uint8ClampedArray(32 * 16 * 4).fill(127), 32, 16);
    const { sdr } = await compressImages(data, data, { quality: 0.95, stripExif: true });
    const { extractUltraHdr } = await import('../makebetterjpegs-codecs.ts');
    const result = await extractUltraHdr(sdr);
    expect(result.baseDimensions).toEqual({ width: 32, height: 16 });
    expect(result.gainMapJpegBytes.length).toBeGreaterThan(0);
  });

  it.each(SIGMA_FIXTURES)('extracts the hdrgm-tagged MPF gain map, not the thumbnail, from %s', async (path, _, headroom) => {
    const { extractUltraHdr } = await import('../makebetterjpegs-codecs.ts');
    const result = await extractUltraHdr(readFileSync(path));
    expect(result.baseDimensions).toEqual({ width: 6016, height: 4012 });
    expect(jpegSize(result.gainMapJpegBytes)).toEqual([3008, 2006]);
    expect(Math.log2(result.gainMapMetadata.hdrCapacityMax)).toBeCloseTo(headroom, 4);
  });

  it.each(SIGMA_FIXTURES)('keeps the real gain map when preserving %s', async (path, outputGainMapSize, headroom) => {
    const { processImage } = await import('../processing-core.ts');
    const input = new File([readFileSync(path)], 'sigma.jpg', { type: 'image/jpeg' });
    const output = await processImage(input, { stripExif: true });
    const { extractUltraHdr } = await import('../makebetterjpegs-codecs.ts');
    const result = await extractUltraHdr(new Uint8Array(await output.arrayBuffer()));
    expect(jpegSize(result.gainMapJpegBytes)).toEqual(outputGainMapSize);
    expect(Math.log2(result.gainMapMetadata.hdrCapacityMax)).toBeCloseTo(headroom, 4);
  }, 60000);

  it('preserves a real Ultra HDR file through the complete pipeline using only the shared engine', async () => {
    const { processImage } = await import('../processing-core.ts');
    const input = new File([readFileSync('fixtures/test_hdr_jpeg_gainmap.jpg')], 'source.jpg', { type: 'image/jpeg' });
    const output = await processImage(input, { stripExif: true });
    const { extractUltraHdr } = await import('../makebetterjpegs-codecs.ts');
    const before = await extractUltraHdr(new Uint8Array(await input.arrayBuffer()));
    const after = await extractUltraHdr(new Uint8Array(await output.arrayBuffer()));
    expect(after.baseDimensions).toEqual(before.baseDimensions);
    expect(after.gainMapMetadata.hdrCapacityMax).toBeCloseTo(before.gainMapMetadata.hdrCapacityMax, 5);
  });
});
