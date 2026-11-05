/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const inferenceSessionCreate = vi.fn();
const wasmBundleSessionCreate = vi.fn();

vi.mock('onnxruntime-web/webgpu', () => ({
  env: {},
  InferenceSession: {
    create: inferenceSessionCreate,
  },
}));

vi.mock('onnxruntime-web/wasm', () => ({
  env: {},
  InferenceSession: {
    create: wasmBundleSessionCreate,
  },
}));

describe('GMNetInferenceSession', () => {
  beforeEach(() => {
    vi.resetModules();
    inferenceSessionCreate.mockReset();
    wasmBundleSessionCreate.mockReset();
  });

  it('reserves the shared ORT WASM runtime with a released probe session', async () => {
    const release = vi.fn(async () => {});
    inferenceSessionCreate.mockResolvedValue({ release });

    const { GMNetInferenceSession } = await import('../gmnet-session.ts');
    const { ORT_RUNTIME_PROBE_MODEL } = await import('../ort-runtime-probe-model.ts');
    const session = new GMNetInferenceSession({
      runtime: { navigator: { userAgent: 'Mozilla/5.0 Firefox/123.0', platform: 'MacIntel' } },
    });

    await session.reserveWasmRuntime();

    expect(wasmBundleSessionCreate).not.toHaveBeenCalled();
    expect(inferenceSessionCreate).toHaveBeenCalledWith(ORT_RUNTIME_PROBE_MODEL, { executionProviders: ['wasm'] });
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('creates wasm sessions on the WebGPU bundle runtime instead of loading a second ORT WASM heap', async () => {
    // JSC allows only a few 4 GiB-max shared WASM memories per process; each ORT copy needs one.
    inferenceSessionCreate.mockResolvedValue({ executionProviders: ['wasm'] });

    const { GMNetInferenceSession } = await import('../gmnet-session.ts');
    const session = new GMNetInferenceSession({
      runtime: {
        navigator: { userAgent: 'Mozilla/5.0 Firefox/123.0', platform: 'MacIntel' },
        performance: { now: () => 100 },
        fetch: vi.fn(async () => new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: { 'content-type': 'application/octet-stream' },
        })),
      },
    });

    await session.init('realworld', { forceExecutionProviders: ['wasm'], forceReload: true });

    expect(wasmBundleSessionCreate).not.toHaveBeenCalled();
    expect(inferenceSessionCreate).toHaveBeenCalledTimes(2);
    expect(inferenceSessionCreate.mock.calls.map(([, options]) => options.executionProviders))
      .toEqual([['wasm'], ['wasm']]);
    expect(session.activeExecutionProvider).toBe('wasm');
  });

  it('preserves model load diagnostics when session creation fails offline', async () => {
    inferenceSessionCreate.mockRejectedValue(new Error('ORT create failed'));

    const { GMNetInferenceSession } = await import('../gmnet-session.ts');
    const runtime = {
      navigator: {
        gpu: {},
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.3 Mobile/15E148 Safari/604.1',
        platform: 'iPhone',
      },
      performance: {
        now: () => 100,
      },
      fetch: vi.fn(async (url) => new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
      })),
    };

    const session = new GMNetInferenceSession({ runtime });

    await expect(
      session.init('realworld', {
        forceExecutionProviders: ['wasm'],
        forceReload: true,
        attemptIndex: 1,
      }),
    ).rejects.toMatchObject({
      message: 'ORT create failed',
      diagnostics: {
        requestedExecutionProviders: ['wasm'],
        modelVariant: 'realworld',
        modelLoadDiagnostics: expect.arrayContaining([
          expect.objectContaining({
            attemptIndex: 1,
            assetLabel: 'GMNet ONNX model',
          }),
          expect.objectContaining({
            attemptIndex: 1,
            assetLabel: 'GMNet ONNX model external data',
          }),
        ]),
      },
    });
  });

  it('preprocesses the global inference image without requiring browser drawing support', async () => {
    const { GMNetInferenceSession } = await import('../gmnet-session.ts');
    const session = new GMNetInferenceSession({
      runtime: {
        navigator: {
          userAgent: 'Mozilla/5.0 Firefox/123.0',
          platform: 'MacIntel',
        },
      },
    });

    const preprocessLocal = vi.fn(async (imageData, width, height) => ({
      imageData,
      width,
      height,
    }));
    session.preprocessLocal = preprocessLocal;

    const imageData = new ImageData(
      new Uint8ClampedArray(4 * 4 * 4).fill(255),
      4,
      4,
    );

    await expect(session.preprocessGlobal(imageData)).resolves.toEqual({
      imageData: expect.objectContaining({
        width: 256,
        height: 256,
      }),
      width: 256,
      height: 256,
    });
    expect(preprocessLocal).toHaveBeenCalledWith(
      expect.objectContaining({
        width: 256,
        height: 256,
      }),
      256,
      256,
    );
  });
});
