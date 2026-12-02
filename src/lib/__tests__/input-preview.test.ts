/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const previewCodecMocks = vi.hoisted(() => ({
  decodeJpegliMock: vi.fn(),
  encodeJpegliMock: vi.fn(async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9])),
}));

vi.mock('../jpegli-decoder.js', () => ({
  decodeJpegli: previewCodecMocks.decodeJpegliMock,
  encodeJpegli: previewCodecMocks.encodeJpegliMock,
}));

const heifPreviewMocks = vi.hoisted(() => ({
  decodeHeifPreviewImageMock: vi.fn(),
}));

vi.mock('../heic-processing.js', () => ({
  decodeHeifPreviewImage: heifPreviewMocks.decodeHeifPreviewImageMock,
}));

vi.mock('../processing-path.js', () => ({
  probeInputProcessingPathFromHeaders: vi.fn(async () => 'sdr'),
}));

describe('input preview JPEG orientation', () => {
  function buildExifPayload(orientation: number): Uint8Array {
    return new Uint8Array([
      0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
      0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
      0x01, 0x00,
      0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00,
      orientation, 0x00, 0x00, 0x00,
      0x00, 0x00, 0x00, 0x00,
    ]);
  }

  function buildJpegWithExif(exifPayload: Uint8Array): Uint8Array {
    const app1Length = exifPayload.length + 2;
    return new Uint8Array([
      0xff, 0xd8,
      0xff, 0xe1,
      (app1Length >> 8) & 0xff,
      app1Length & 0xff,
      ...exifPayload,
      0xff, 0xd9,
    ]);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    previewCodecMocks.decodeJpegliMock.mockResolvedValue({
      width: 4,
      height: 2,
      data: new Uint8ClampedArray(4 * 2 * 4).fill(128),
    });
  });

  it('creates previews from display-oriented JPEG pixels by default', async () => {
    const { createPreviewBlobFromImageBlob } = await import('../input-preview.ts');
    const orientedJpeg = buildJpegWithExif(buildExifPayload(6));
    const blob = new Blob([orientedJpeg], { type: 'image/jpeg' });

    await createPreviewBlobFromImageBlob(blob);

    expect(previewCodecMocks.encodeJpegliMock).toHaveBeenCalledTimes(1);
    const [previewImageData] = previewCodecMocks.encodeJpegliMock.mock.calls[0];
    expect(previewImageData).toMatchObject({
      width: 2,
      height: 4,
    });
  });
});

describe('input preview HEIF stride', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('compacts padded-stride HEIF preview rows before encoding', async () => {
    const width = 3;
    const height = 2;
    const strideBytes = 16; // 12 pixel bytes + 4 padding bytes per row
    const padded = new Uint8Array(strideBytes * height).fill(0xee);
    const expected = new Uint8Array(width * height * 4);
    for (let row = 0; row < height; row += 1) {
      for (let i = 0; i < width * 4; i += 1) {
        const value = row * 100 + i;
        padded[row * strideBytes + i] = value;
        expected[row * width * 4 + i] = value;
      }
    }
    heifPreviewMocks.decodeHeifPreviewImageMock.mockResolvedValue({
      data: padded,
      width,
      height,
      strideBytes,
      pixelFormat: 'rgba8',
      bitDepth: 8,
    });
    const { createInputPreviewTask } = await import('../input-preview.ts');

    const task = await createInputPreviewTask(new File([new Uint8Array([0])], 'padded.heic', { type: 'image/heic' }));

    expect(task?.status).toBe('ready');
    expect(previewCodecMocks.encodeJpegliMock).toHaveBeenCalledTimes(1);
    const [previewImageData] = previewCodecMocks.encodeJpegliMock.mock.calls[0];
    expect(previewImageData).toMatchObject({ width, height });
    expect(Array.from(previewImageData.data)).toEqual(Array.from(expected));
  });
});
