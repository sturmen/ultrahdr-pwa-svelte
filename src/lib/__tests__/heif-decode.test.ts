import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMakeBetterJpegsAssets } from '../../test/makebetterjpegs-assets.ts';

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(`fixtures/${name}`));

describe('engine HEIF decode', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    vi.stubGlobal('__ultrahdrDiagnosticsRecorder', undefined);
    installMakeBetterJpegsAssets();
  });
  afterEach(() => vi.unstubAllGlobals());

  async function expectOperation(operation: string, outcome = 'completed'): Promise<void> {
    const { getRecordedDiagnosticsEvents } = await import('../diagnostics-events.ts');
    expect(getRecordedDiagnosticsEvents()).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: `makebetterjpegs-operation-${outcome}`, context: expect.objectContaining({ operation }) }),
      expect.objectContaining({ name: 'makebetterjpegs-instance-released', context: expect.objectContaining({ operation }) }),
    ]));
  }

  it('decodes the primary image to tightly packed RGBA8', async () => {
    const { decodeHeifPrimary } = await import('../heif-decode.ts');
    const image = await decodeHeifPrimary(fixture('test_screenshot.heic'));
    expect([image.width, image.height, image.strideBytes, image.pixelFormat, image.bitDepth])
      .toEqual([1206, 2622, 1206 * 4, 'rgba8', 8]);
    expect(image.data.byteLength).toBe(1206 * 2622 * 4);
    await expectOperation('decode-heif');
  }, 60_000);

  it('decodes the gain map of a gain-map HEIF and reports none for other HEIFs', async () => {
    const { decodeHeifGainMap } = await import('../heif-decode.ts');
    const gainMap = await decodeHeifGainMap(fixture('test_hdr_heif_gainmap.HEIC'));
    expect(gainMap).not.toBeNull();
    expect(gainMap!.width).toBeLessThan(5712);
    expect(gainMap!.height).toBeLessThan(4284);
    expect(gainMap!.data.byteLength).toBe(gainMap!.width * gainMap!.height * 4);
    expect(await decodeHeifGainMap(fixture('test_screenshot.heic'))).toBeNull();
    await expectOperation('decode-heif-gain-map');
  }, 60_000);

  it('decodes the embedded thumbnail for previews', async () => {
    const { decodeHeifPreview } = await import('../heif-decode.ts');
    const preview = await decodeHeifPreview(fixture('test_hdr_heif_gainmap.HEIC'));
    expect(preview.width).toBeLessThan(5712);
    expect(preview.width / preview.height).toBeCloseTo(5712 / 4284, 1);
    expect(preview.data.byteLength).toBe(preview.width * preview.height * 4);
    await expectOperation('decode-heif-preview');
  }, 60_000);

  it('decodes an HDR primary image to little-endian RGBA16 with its bit depth', async () => {
    const { decodeHeifPrimaryRgba16 } = await import('../heif-decode.ts');
    const image = await decodeHeifPrimaryRgba16(fixture('test_hdr_no_gain_map.HIF'));
    expect([image.width, image.height, image.strideBytes, image.bitsPerPixel])
      .toEqual([8192, 5464, 8192 * 8, 10]);
    expect(image.data.byteLength).toBe(8192 * 5464 * 8);
    await expectOperation('decode-heif-rgba16');
  }, 120_000);

  it('rejects bytes that are not HEIF and records the failed operation', async () => {
    const { decodeHeifPrimary } = await import('../heif-decode.ts');
    await expect(decodeHeifPrimary(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow(/libheif/);
    await expectOperation('decode-heif', 'failed');
  });
});
