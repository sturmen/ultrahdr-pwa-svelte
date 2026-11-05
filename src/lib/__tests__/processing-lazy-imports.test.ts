import { assembleUltraHdr } from '../makebetterjpegs-codecs.ts';
/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { encoderSpies } = vi.hoisted(() => ({
  encoderSpies: {
    init: vi.fn(async () => {}),
    setCompressedBaseImage: vi.fn(),
    setCompressedGainMapImage: vi.fn(),
    setExifData: vi.fn(),
    encode: vi.fn(),
    getEncodedData: vi.fn(() => new Uint8Array([0xff, 0xd8, 0xff, 0xd9])),
    destroy: vi.fn(),
  },
}));

type JpegliDecodedImage = {
  width: number;
  height: number;
  data: Uint8ClampedArray;
};

vi.mock('../heic-processing.js', () => {
  throw new Error('HEIC module should not be imported for JPEG processing');
});

vi.mock('../tiff-processing.js', () => ({
  processTiff: vi.fn(async (file) => file),
}));

vi.mock('../gain-map-generator.js', () => {
  class GmnetGainMapGenerator {
    async generate(imageData) {
      const size = imageData.width * imageData.height * 4;
      const data = new Uint8ClampedArray(size).fill(120);
      for (let i = 3; i < size; i += 4) {
        data[i] = 255;
      }
      return {
        gainMapImageData: new ImageData(data, imageData.width, imageData.height),
        metadata: {
          gainMapMin: [1.0, 1.0, 1.0],
          gainMapMax: [8.0, 8.0, 8.0],
          gamma: [1.0, 1.0, 1.0],
          offsetSdr: [0, 0, 0],
          offsetHdr: [0, 0, 0],
          hdrCapacityMin: 1.0,
          hdrCapacityMax: 8.0,

        },
      };
    }
  }

  return { GmnetGainMapGenerator };
});

vi.mock('../input-exif.js', () => ({
  extractExifApp1PayloadFromInput: vi.fn(() => null),
  setInputExifProbeSink: vi.fn(),
}));

vi.mock('../ultrahdr-wasm.js', () => ({
  isWasmLoaded: vi.fn(() => true),
  isAvailable: vi.fn(async () => true),
  isUhdrImage: vi.fn(async () => false),
  UHDRDecoder: vi.fn(),
  UHDREncoder: vi.fn().mockImplementation(function () {
    return encoderSpies;
  }),
}));

vi.mock('../jpegli-decoder.js', () => ({
  encodeJpegli: vi.fn(async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9])),
  decodeJpegli: vi.fn(async (): Promise<JpegliDecodedImage> => ({
    width: 4,
    height: 4,
    data: new Uint8ClampedArray(4 * 4 * 4).fill(127),
  })),
}));

vi.mock('../wasm-memory-reclaim.ts', () => ({ reclaimUnreachableWasmMemory: vi.fn(() => true) }));

describe('processing-core lazy imports', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('processes JPEG inputs without importing HEIC module', async () => {
    const { processImage } = await import('../processing-core.js');
    const file = new File([new Uint8Array([1, 2, 3, 4])], 'input.jpg', { type: 'image/jpeg' });

    const result = await processImage(file, {
      stripExif: true,
      discardGainMap: true,
    });

    expect(result).toBeInstanceOf(Blob);
    expect(assembleUltraHdr).toHaveBeenCalledTimes(1);
  });

  it('reclaims unreachable WASM heaps from earlier jobs before loading codecs', async () => {
    const { processImage } = await import('../processing-core.js');
    const { reclaimUnreachableWasmMemory } = await import('../wasm-memory-reclaim.ts');
    const onProgress = vi.fn();
    const file = new File([new Uint8Array([1, 2, 3, 4])], 'input.jpg', { type: 'image/jpeg' });

    await processImage(file, { stripExif: true, discardGainMap: true, onProgress });

    expect(reclaimUnreachableWasmMemory).toHaveBeenCalledTimes(1);
    expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({
      phase: 'stage-progress',
      stage: 'wasm-load',
      substage: 'wasm-memory-reclaimed',
    }));
  });
});

vi.mock('../makebetterjpegs-codecs.ts', async (importOriginal) => ({
  ...await importOriginal<typeof import('../makebetterjpegs-codecs.ts')>(),
  assembleUltraHdr: vi.fn(async () => encoderSpies.getEncodedData()),
}));
