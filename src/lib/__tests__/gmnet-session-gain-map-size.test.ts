/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('onnxruntime-web/webgpu', () => ({
  env: {},
  InferenceSession: { create: vi.fn() },
  Tensor: class {
    type: string;
    data: Float32Array;
    dims: number[];
    constructor(type: string, data: Float32Array, dims: number[]) {
      this.type = type;
      this.data = data;
      this.dims = dims;
    }
  },
}));

const SOURCE_WIDTH = 37;
const SOURCE_HEIGHT = 23;
const QMAX = 1.5;
const red = (x: number, y: number) => (2 * x) + (3 * y);

function createSourceImageData(): ImageData {
  const data = new Uint8ClampedArray(SOURCE_WIDTH * SOURCE_HEIGHT * 4);
  for (let y = 0; y < SOURCE_HEIGHT; y += 1) {
    for (let x = 0; x < SOURCE_WIDTH; x += 1) {
      const offset = ((y * SOURCE_WIDTH) + x) * 4;
      data[offset] = red(x, y);
      data[offset + 3] = 255;
    }
  }
  return new ImageData(data, SOURCE_WIDTH, SOURCE_HEIGHT);
}

async function createSession() {
  const { GMNetInferenceSession } = await import('../gmnet-session.ts');
  const session = new GMNetInferenceSession({
    runtime: { navigator: { userAgent: 'UnitTestAgent/1.0' } } as unknown as typeof globalThis,
  });
  const scalar = (value: number) => ({ data: new Float32Array([value]), dims: [1] });
  Object.assign(session, {
    activeExecutionProvider: 'wasm',
    preprocessGlobal: async () => scalar(0),
    globalSession: { run: async () => ({ wker: scalar(0), wchn: scalar(0), qmax: scalar(QMAX) }) },
    // INGM = the tile's red channel, so the expected map is analytic.
    localSession: {
      run: async ({ local_input }: { local_input: { data: Float32Array; dims: number[] } }) => {
        const [, , height, width] = local_input.dims as [number, number, number, number];
        return { ingm: { data: local_input.data.slice(0, width * height), dims: [1, 1, height, width] } };
      },
    },
  });
  return session;
}

function expectedEncoded(gx: number, gy: number, mapWidth: number, mapHeight: number): number {
  const sx = ((gx + 0.5) * SOURCE_WIDTH / mapWidth) - 0.5;
  const sy = ((gy + 0.5) * SOURCE_HEIGHT / mapHeight) - 0.5;
  const ingm = red(sx, sy) / 255;
  return Math.floor(Math.max(0, Math.min(1, ingm * QMAX)) * 255);
}

describe('GMNet tiled inference gain-map size', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('accumulates into a quarter-size map and never allocates a full-resolution one', async () => {
    const session = await createSession();
    const context = await session.prepareTiledInference(createSourceImageData(), {
      gmnetTileInputSize: 16,
      gmnetTileHaloPx: 4,
      memoryTier: 'high',
    });
    expect(context.gainMapWidth).toBe(10);
    expect(context.gainMapHeight).toBe(6);
    expect(context.accumIngm!.length).toBe(60);
    expect(context.weightAccumIngm!.length).toBe(60);
    expect(context.tiles!.length).toBeGreaterThan(4);
  });

  it('resamples INGM bilinearly at the library sample positions before applying qmax', async () => {
    const session = await createSession();
    const context = await session.prepareTiledInference(createSourceImageData(), {
      gmnetTileInputSize: 16,
      gmnetTileHaloPx: 4,
      memoryTier: 'high',
    });
    for (let tileIndex = 0; tileIndex < context.tiles!.length; tileIndex += 1) {
      await session.runTileStep(context, tileIndex);
    }
    const rgba = session.finalizeTiledInference(context);

    expect(rgba.length).toBe(10 * 6 * 4);
    let maxDiff = 0;
    for (let gy = 0; gy < 6; gy += 1) {
      for (let gx = 0; gx < 10; gx += 1) {
        const offset = ((gy * 10) + gx) * 4;
        expect(rgba[offset + 1]).toBe(rgba[offset]);
        expect(rgba[offset + 2]).toBe(rgba[offset]);
        expect(rgba[offset + 3]).toBe(255);
        maxDiff = Math.max(maxDiff, Math.abs(rgba[offset]! - expectedEncoded(gx, gy, 10, 6)));
      }
    }
    // Float32 accumulation may move a value sitting exactly on a code boundary.
    expect(maxDiff).toBeLessThanOrEqual(1);
  });
});
