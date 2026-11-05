import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMakeBetterJpegsAssets } from '../../test/makebetterjpegs-assets.ts';

const pixels = [255, 0, 0, 255, 0, 255, 0, 255];
describe('engine raster transforms', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    vi.stubGlobal('__ultrahdrDiagnosticsRecorder', undefined);
    installMakeBetterJpegsAssets();
  });
  afterEach(() => vi.unstubAllGlobals());

  async function expectOperation(operation: string): Promise<void> {
    const { getRecordedDiagnosticsEvents } = await import('../diagnostics-events.ts');
    expect(getRecordedDiagnosticsEvents()).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'makebetterjpegs-operation-completed', context: expect.objectContaining({ operation }) }),
      expect.objectContaining({ name: 'makebetterjpegs-instance-released', context: expect.objectContaining({ operation }) }),
    ]));
  }

  it('resizes constant RGBA pixels and preserves color space and caller storage', async () => {
    const { resizeRasterImage } = await import('../raster-image.ts');
    const data = new Uint8ClampedArray([17, 34, 51, 91, 17, 34, 51, 91]);
    const result = await resizeRasterImage({ width: 2, height: 1, data, colorSpace: 'display-p3' }, 4, 3);
    expect([result.width, result.height, result.colorSpace]).toEqual([4, 3, 'display-p3']);
    expect([...result.data]).toEqual(Array.from({ length: 12 }, () => [17, 34, 51, 91]).flat());
    expect([...data]).toEqual([17, 34, 51, 91, 17, 34, 51, 91]);
    await expectOperation('resize-raster');
  });

  it.each([
    [90, 1, 2, pixels], [180, 2, 1, pixels.slice(4).concat(pixels.slice(0, 4))],
    [270, 1, 2, pixels.slice(4).concat(pixels.slice(0, 4))],
  ])('rotates clockwise %i degrees with exact pixels', async (angle, width, height, expected) => {
    const { rotateRasterImage } = await import('../raster-image.ts');
    const data = new Uint8ClampedArray(pixels);
    const result = await rotateRasterImage({ width: 2, height: 1, data }, Number(angle));
    expect([result.width, result.height]).toEqual([width, height]);
    expect([...result.data]).toEqual(expected);
    expect([...data]).toEqual(pixels);
    await expectOperation('rotate-raster');
  });

  it('returns unchanged ImageData for identity transforms without loading a codec', async () => {
    const { resizeRasterImage, rotateRasterImage } = await import('../raster-image.ts');
    const source = new ImageData(new Uint8ClampedArray(pixels), 2, 1);
    expect(await resizeRasterImage(source, 2, 1)).toBe(source);
    expect(await rotateRasterImage(source, 360)).toBe(source);
    expect(fetch).not.toHaveBeenCalled();
  });
});
