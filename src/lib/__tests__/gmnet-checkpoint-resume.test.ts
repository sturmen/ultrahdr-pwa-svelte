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
const INTERRUPT_AT_TILE = 2;

function createSourceImageData(): ImageData {
  const data = new Uint8ClampedArray(SOURCE_WIDTH * SOURCE_HEIGHT * 4);
  for (let y = 0; y < SOURCE_HEIGHT; y += 1) {
    for (let x = 0; x < SOURCE_WIDTH; x += 1) {
      const offset = ((y * SOURCE_WIDTH) + x) * 4;
      data[offset] = (2 * x) + (3 * y);
      data[offset + 3] = 255;
    }
  }
  return new ImageData(data, SOURCE_WIDTH, SOURCE_HEIGHT);
}

async function createSession(interruptAtTile: number | null) {
  const { GMNetInferenceSession } = await import('../gmnet-session.ts');
  const session = new GMNetInferenceSession({
    runtime: { navigator: { userAgent: 'UnitTestAgent/1.0' } } as unknown as typeof globalThis,
  });
  const scalar = (value: number) => ({ data: new Float32Array([value]), dims: [1] });
  const prepare = session.prepareTiledInference.bind(session);
  const runTileStep = session.runTileStep.bind(session);
  Object.assign(session, {
    activeExecutionProvider: 'wasm',
    preprocessGlobal: async () => scalar(0),
    globalSession: { run: async () => ({ wker: scalar(0), wchn: scalar(0), qmax: scalar(QMAX) }) },
    localSession: {
      run: async ({ local_input }: { local_input: { data: Float32Array; dims: number[] } }) => {
        const [, , height, width] = local_input.dims as [number, number, number, number];
        return { ingm: { data: local_input.data.slice(0, width * height), dims: [1, 1, height, width] } };
      },
    },
    prepareTiledInference: (imageData: ImageData, options: Record<string, unknown>) => prepare(imageData, {
      ...options,
      gmnetTileInputSize: 16,
      gmnetTileHaloPx: 4,
      memoryTier: 'high',
    }),
    runTileStep: async (context: Parameters<typeof runTileStep>[0], tileIndex: number) => {
      if (tileIndex === interruptAtTile) {
        throw new Error('simulated tab reload');
      }
      return runTileStep(context, tileIndex);
    },
  });
  return session;
}

async function generate(runtime: object, interruptAtTile: number | null, checkpointing: 'off' | 'force') {
  const { GmnetGainMapGenerator } = await import('../gain-map-generator.ts');
  const { GMNetCheckpointStore } = await import('../gmnet-checkpoint-store.js');
  const session = await createSession(interruptAtTile);
  const generator = new GmnetGainMapGenerator({
    sessionFactory: () => session,
    buildMetadata: () => ({ hdrCapacityMax: 2.3 }),
    runtime: { fetch, ImageData, document, navigator: { userAgent: 'UnitTestAgent/1.0' } },
    checkpointStoreFactory: () => new GMNetCheckpointStore({ runtime }),
  } as never);
  return generator.generate(createSourceImageData(), { gmnetCheckpointing: checkpointing, gmnetExecutionProvider: 'wasm' });
}

describe('GMNet checkpoint resume', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('produces the same gain map as an uninterrupted run after resuming from a checkpoint', async () => {
    const expected = await generate({}, null, 'off');

    const sharedStorage = {};
    await expect(generate(sharedStorage, INTERRUPT_AT_TILE, 'force')).rejects.toThrow('simulated tab reload');
    const resumed = await generate(sharedStorage, null, 'force');

    expect(Array.from(resumed.gainMapImageData.data)).toEqual(Array.from(expected.gainMapImageData.data));
  });
});
