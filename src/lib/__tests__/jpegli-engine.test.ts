import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMakeBetterJpegsAssets } from '../../test/makebetterjpegs-assets.ts';

function pixels(width = 32, height = 65): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([190, 100, 30, 255], i);
  return new ImageData(data, width, height);
}

describe('JPEG codec through makebetterjpegs', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    vi.stubGlobal('__ultrahdrDiagnosticsRecorder', undefined);
    installMakeBetterJpegsAssets();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('round trips real pixels with monotonic row progress and heap release', async () => {
    const { encodeJpegli, decodeJpegli } = await import('../jpegli-decoder.ts');
    const progress: number[] = [];
    const source = pixels();
    const result = await encodeJpegli(source, 92, { onProgress: value => progress.push(value) });
    const decoded = await decodeJpegli(result);
    expect([decoded.width, decoded.height]).toEqual([source.width, source.height]);
    expect(decoded.data[0]).toBeCloseTo(190, -1);
    expect(decoded.data[3]).toBe(255);
    expect(source.data[0]).toBe(190);
    expect(progress.length).toBeGreaterThan(2);
    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(100);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    const { getRecordedDiagnosticsEvents } = await import('../diagnostics-events.ts');
    expect(getRecordedDiagnosticsEvents().filter(event => event.name === 'makebetterjpegs-instance-released')).toHaveLength(2);
  });

  it('encodes a 4 MP image within an 8 MiB codec heap instead of buffering full-frame coefficients', async () => {
    const { encodeJpegli } = await import('../jpegli-decoder.ts');
    await encodeJpegli(pixels(2048, 2048), 95);
    const { getRecordedDiagnosticsEvents } = await import('../diagnostics-events.ts');
    const complete = getRecordedDiagnosticsEvents().find(event => event.name === 'makebetterjpegs-operation-completed');
    expect(complete?.context.memoryBytes).toBeLessThanOrEqual(8 * 1024 * 1024);
  });

  it('decodes baseline JPEG directly into RGBA without a second full-color frame', async () => {
    const { encodeJpegli, decodeJpegli } = await import('../jpegli-decoder.ts');
    const encoded = await encodeJpegli(pixels(2048, 2048), 95);
    const decoded = await decodeJpegli(encoded);
    expect(decoded.data.length).toBe(2048 * 2048 * 4);
    const { getRecordedDiagnosticsEvents } = await import('../diagnostics-events.ts');
    const complete = getRecordedDiagnosticsEvents().find(event => event.name === 'makebetterjpegs-operation-completed' && event.context.operation === 'decode-raster');
    expect(complete?.context.memoryBytes).toBeLessThanOrEqual(24 * 1024 * 1024);
  });

  it('is deterministic across chunk options, including single-row input', async () => {
    const { encodeJpegli } = await import('../jpegli-decoder.ts');
    const source = pixels(7, 1);
    const first = await encodeJpegli(source, 88, { chunkRows: 0 });
    const second = await encodeJpegli(source, 88, { chunkRows: 999 });
    expect(second).toEqual(first);
  });

  it('preserves supplied ICC profile bytes', async () => {
    const { encodeJpegli } = await import('../jpegli-decoder.ts');
    const iccProfile = new Uint8Array([73, 67, 67, 95, 80, 51]);
    const jpeg = await encodeJpegli(pixels(3, 2), 91, { iccProfile });
    expect(Buffer.from(jpeg).includes(Buffer.from(iccProfile))).toBe(true);
  });

  it('encodes gain maps as a single JPEG component', async () => {
    const { encodeJpegli } = await import('../jpegli-decoder.ts');
    const jpeg = await encodeJpegli(pixels(3, 2), 93, { inputMode: 'grayscale' });
    let count = 0;
    for (let i = 2; i + 9 < jpeg.length;) {
      const marker = jpeg[i + 1];
      if (marker === 0xc0 || marker === 0xc2) { count = jpeg[i + 9]; break; }
      i += 2 + (jpeg[i + 2] << 8 | jpeg[i + 3]);
    }
    expect(count).toBe(1);
  });

  it.each([[89, 0x22], [90, 0x11], [100, 0x11]])('preserves JPEG chroma quality at %i', async (quality, sampling) => {
    const { encodeJpegli } = await import('../jpegli-decoder.ts');
    const jpeg = await encodeJpegli(pixels(3, 2), quality);
    let actual = 0;
    for (let i = 2; i + 11 < jpeg.length;) {
      const marker = jpeg[i + 1];
      if (marker === 0xc0 || marker === 0xc2) { actual = jpeg[i + 11]; break; }
      i += 2 + (jpeg[i + 2] << 8 | jpeg[i + 3]);
    }
    expect(actual).toBe(sampling);
  });

  it('rejects invalid pixel geometry before loading a codec', async () => {
    const { encodeJpegli } = await import('../jpegli-decoder.ts');
    await expect(encodeJpegli({ width: 10, height: 10, data: new Uint8ClampedArray(4) }, 95)).rejects.toThrow(/pixel|dimension/i);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([[0, 1], [-1, 1], [101, 100], [Infinity, 95], [NaN, 95]])('normalizes quality %s to %s', async (quality, expected) => {
    const { encodeJpegli } = await import('../jpegli-decoder.ts');
    const source = pixels();
    expect(await encodeJpegli(source, quality)).toEqual(await encodeJpegli(source, expected));
  });

  it('contains observer errors and rejects corrupt JPEG input', async () => {
    const { encodeJpegli, decodeJpegli } = await import('../jpegli-decoder.ts');
    await expect(encodeJpegli(pixels(1, 1), 95, { onProgress: () => { throw new Error('observer'); } })).resolves.toBeInstanceOf(Uint8Array);
    await expect(decodeJpegli(new Uint8Array([255, 216, 255, 217]))).rejects.toThrow();
  });

  it('bootstraps without retaining a heap and supports an explicit reload', async () => {
    const { bootstrapJpegliRuntime, resetJpegliBootstrapState } = await import('../jpegli-decoder.ts');
    await expect(bootstrapJpegliRuntime()).resolves.toMatchObject({ ready: true });
    resetJpegliBootstrapState();
    await expect(bootstrapJpegliRuntime()).resolves.toMatchObject({ ready: true });
    expect(fetch).toHaveBeenCalledTimes(4);
  });
});
