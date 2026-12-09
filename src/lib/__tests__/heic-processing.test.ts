/**
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMakeBetterJpegsAssets } from '../../test/makebetterjpegs-assets.ts';

const processHeifHdrMock = vi.hoisted(() => vi.fn());

vi.mock('../heif-hdr-processing.js', () => ({
  processHeifHdr: processHeifHdrMock,
}));

function fixtureFile(name: string, type = 'image/heic'): File {
  const bytes = readFileSync(`fixtures/${name}`);
  const file = new File([bytes], name, { type });
  file.arrayBuffer = vi.fn(async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  return file;
}

async function engineOperations(): Promise<string[]> {
  const { getRecordedDiagnosticsEvents } = await import('../diagnostics-events.ts');
  return getRecordedDiagnosticsEvents()
    .filter(event => event.name === 'makebetterjpegs-operation-completed')
    .map(event => String((event.context as { operation?: unknown }).operation));
}

describe('heic-processing', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    vi.stubGlobal('__ultrahdrDiagnosticsRecorder', undefined);
    installMakeBetterJpegsAssets();
    processHeifHdrMock.mockReset();
  });

  afterEach(() => vi.unstubAllGlobals());

  it('decodes an HEIC without a gain map to RGBA8 for gain-map generation', async () => {
    const { processHeic } = await import('../heic-processing.ts');
    const result = await processHeic(fixtureFile('test_screenshot.heic'));
    expect(result).toMatchObject({ width: 1206, height: 2622, strideBytes: 1206 * 4, pixelFormat: 'rgba8', bitDepth: 8 });
    expect(await engineOperations()).toEqual(['decode-heif-gain-map', 'decode-heif']);
  }, 60_000);

  it('returns the primary image and native gain map with the source gain-map metadata', async () => {
    const { processHeic } = await import('../heic-processing.ts');
    const result = await processHeic(fixtureFile('test_hdr_heif_gainmap.HEIC'));
    expect(result).toMatchObject({
      name: 'test_hdr_heif_gainmap.HEIC',
      sdr: { width: 5712, height: 4284, strideBytes: 5712 * 4, pixelFormat: 'rgba8', bitDepth: 8 },
      gainMap: { pixelFormat: 'rgba8', bitDepth: 8 },
    });
    if (!('gainMap' in result)) throw new Error('expected preserved components');
    expect(result.gainMap.width).toBeLessThan(5712);
    expect(result.gainMap.data.byteLength).toBe(result.gainMap.width * result.gainMap.height * 4);
    expect(result.gainMapHeadroom).toBeGreaterThan(1);
  }, 60_000);

  it('skips gain-map extraction when the gain map is discarded', async () => {
    const { processHeic } = await import('../heic-processing.ts');
    const result = await processHeic(fixtureFile('test_hdr_heif_gainmap.HEIC'), { discardGainMap: true });
    expect(result).toMatchObject({ width: 5712, height: 4284, pixelFormat: 'rgba8' });
    expect(await engineOperations()).toEqual(['decode-heif']);
  }, 60_000);

  it('routes Rec.2020 PQ/HLG HEIF to the HDR-intent path without decoding an SDR raster', async () => {
    const hdrIntent = { kind: 'hdr-intent-heif' };
    processHeifHdrMock.mockResolvedValue(hdrIntent);
    const { processHeic } = await import('../heic-processing.ts');
    const file = fixtureFile('test_hdr_no_gain_map.HIF', 'image/heif');
    expect(await processHeic(file)).toBe(hdrIntent);
    expect(processHeifHdrMock).toHaveBeenCalledWith(file);
    expect(await engineOperations()).toEqual(['decode-heif-gain-map']);
  }, 60_000);

  it('rejects files libheif cannot read', async () => {
    const { processHeic } = await import('../heic-processing.ts');
    const file = new File([new Uint8Array([1, 2, 3, 4])], 'broken.heic', { type: 'image/heic' });
    file.arrayBuffer = vi.fn(async () => new Uint8Array([1, 2, 3, 4]).buffer);
    await expect(processHeic(file)).rejects.toThrow(/libheif/);
  });

  it('decodes the embedded thumbnail for previews', async () => {
    const { decodeHeifPreviewImage } = await import('../heic-processing.ts');
    const preview = await decodeHeifPreviewImage(fixtureFile('test_hdr_heif_gainmap.HEIC'));
    expect(preview.width).toBeLessThan(5712);
    expect(preview).toMatchObject({ pixelFormat: 'rgba8', strideBytes: preview.width * 4 });
  }, 60_000);

  it('extracts full preserved gain-map metadata from embedded HDR gain-map XMP', async () => {
    const headroom = 7.5;
    const headroomLog2 = Math.log2(headroom);
    const xmp = `<?xpacket begin=""?><x:xmpmeta><rdf:RDF><rdf:Description hdrgm:Version="1"><hdrgm:GainMapMin><rdf:Seq><rdf:li>0</rdf:li><rdf:li>0</rdf:li><rdf:li>0</rdf:li></rdf:Seq></hdrgm:GainMapMin><hdrgm:GainMapMax><rdf:Seq><rdf:li>${headroomLog2}</rdf:li><rdf:li>${headroomLog2}</rdf:li><rdf:li>${headroomLog2}</rdf:li></rdf:Seq></hdrgm:GainMapMax><hdrgm:Gamma><rdf:Seq><rdf:li>1.2</rdf:li><rdf:li>1.2</rdf:li><rdf:li>1.2</rdf:li></rdf:Seq></hdrgm:Gamma><rdf:Description hdrgm:OffsetSDR="0.125" hdrgm:OffsetHDR="0.25" hdrgm:HDRCapacityMin="0" hdrgm:HDRCapacityMax="${headroomLog2}" /></rdf:Description></rdf:RDF></x:xmpmeta>`;
    const { parseHdrGainMapMetadataFromText } = await import('../gain-map-metadata.js');
    expect(parseHdrGainMapMetadataFromText(`heic-prefix ${xmp} heic-suffix`)).toMatchObject({
      gainMapMin: [1, 1, 1],
      gainMapMax: [expect.closeTo(headroom, 8), expect.closeTo(headroom, 8), expect.closeTo(headroom, 8)],
      gamma: [1.2, 1.2, 1.2],
      offsetSdr: [0.125, 0.125, 0.125],
      offsetHdr: [0.25, 0.25, 0.25],
      hdrCapacityMin: 1,
      hdrCapacityMax: expect.closeTo(headroom, 8),
    });
  });
});
