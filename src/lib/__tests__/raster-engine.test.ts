import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encode } from 'fast-png';
import { installMakeBetterJpegsAssets } from '../../test/makebetterjpegs-assets.ts';

function rgbTiff(width: number, height: number): Uint8Array<ArrayBuffer> {
  const tags = [[256, 4, 1, width], [257, 4, 1, height], [258, 3, 3, 122],
    [259, 3, 1, 1], [262, 3, 1, 2], [273, 4, 1, 128], [277, 3, 1, 3],
    [278, 4, 1, height], [279, 4, 1, width * height * 3]];
  const bytes = new Uint8Array(128 + width * height * 3);
  const view = new DataView(bytes.buffer);
  bytes.set([73, 73, 42, 0, 8, 0, 0, 0]);
  view.setUint16(8, tags.length, true);
  tags.forEach(([tag, type, count, value], index) => {
    const offset = 10 + index * 12;
    view.setUint16(offset, tag, true);
    view.setUint16(offset + 2, type, true);
    view.setUint32(offset + 4, count, true);
    view.setUint32(offset + 8, value, true);
  });
  bytes.set([8, 0, 8, 0, 8, 0], 122);
  for (let i = 128; i < bytes.length; i += 3) bytes.set([17, 34, 51], i);
  return bytes;
}

async function expectReleased(): Promise<void> {
  const { getRecordedDiagnosticsEvents } = await import('../diagnostics-events.ts');
  expect(getRecordedDiagnosticsEvents().some(event => event.name === 'makebetterjpegs-instance-released')).toBe(true);
}

describe('shared native raster decoding', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    vi.stubGlobal('__ultrahdrDiagnosticsRecorder', undefined);
    installMakeBetterJpegsAssets();
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    { channels: 1, input: [17], expected: [17, 17, 17, 255] },
    { channels: 2, input: [17, 91], expected: [17, 17, 17, 91] },
    { channels: 3, input: [17, 34, 51], expected: [17, 34, 51, 255] },
    { channels: 4, input: [17, 34, 51, 91], expected: [17, 34, 51, 91] },
  ])('expands $channels-channel PNG with alpha and releases the codec heap', async ({ channels, input, expected }) => {
    const { decodeRasterBuffer } = await import('../raster-image.ts');
    const png = encode({ width: 1, height: 1, channels, data: new Uint8Array(input) });
    const result = await decodeRasterBuffer(png, 'display-p3');
    expect([result.width, result.height, result.colorSpace]).toEqual([1, 1, 'display-p3']);
    expect([...result.data]).toEqual(expected);
    await expectReleased();
  });

  it.each([[2, 1, 'tiny.tiff'], [1, 2, 'tiny.tif']])('decodes TIFF %ix%i (%s) through the shared codec', async (width, height, name) => {
    const { processTiff } = await import('../tiff-processing.ts');
    const result = await processTiff(new File([rgbTiff(Number(width), Number(height))], String(name)));
    expect(result).toMatchObject({ width, height, strideBytes: Number(width) * 4, pixelFormat: 'rgba8', bitDepth: 8 });
    expect([...result.data]).toEqual([17, 34, 51, 255, 17, 34, 51, 255]);
    await expectReleased();
  });

  it('rejects corrupt raster input with a failure breadcrumb and released heap', async () => {
    const { processTiff } = await import('../tiff-processing.ts');
    await expect(processTiff(new Blob(['bad TIFF']))).rejects.toThrow();
    const { getRecordedDiagnosticsEvents } = await import('../diagnostics-events.ts');
    expect(getRecordedDiagnosticsEvents().some(event => event.name === 'makebetterjpegs-operation-failed')).toBe(true);
    await expectReleased();
  });
});
