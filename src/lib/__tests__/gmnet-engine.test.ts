import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMakeBetterJpegsAssets } from '../../test/makebetterjpegs-assets.ts';

vi.mock('onnxruntime-web/webgpu', () => ({
  env: {},
  Tensor: class {
    constructor(readonly type: string, readonly data: Float32Array, readonly dims: number[]) {}
  },
}));

describe('engine GMNet input preparation', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    vi.stubGlobal('__ultrahdrDiagnosticsRecorder', undefined);
    installMakeBetterJpegsAssets();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('normalizes RGBA into planar RGB float32 while retaining caller pixels', async () => {
    const { GMNetInferenceSession } = await import('../gmnet-session.ts');
    const session = new GMNetInferenceSession();
    const pixels = [255, 128, 0, 91, 0, 64, 255, 255];
    const input = new ImageData(new Uint8ClampedArray(pixels), 2, 1);
    const tensor = await session.preprocessLocal(input, 2, 1);
    expect(tensor.dims).toEqual([1, 3, 1, 2]);
    expect([...tensor.data ?? []]).toEqual([...new Float32Array([1, 0, 128 / 255, 64 / 255, 0, 1])]);
    expect([...input.data]).toEqual(pixels);
    const { getRecordedDiagnosticsEvents } = await import('../diagnostics-events.ts');
    expect(getRecordedDiagnosticsEvents()).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'makebetterjpegs-operation-completed', context: expect.objectContaining({ operation: 'prepare-gmnet-input' }) }),
      expect.objectContaining({ name: 'makebetterjpegs-instance-released', context: expect.objectContaining({ operation: 'prepare-gmnet-input' }) }),
    ]));
  });
  it('quantizes gain maps with engine clamping warnings and releases the instance', async () => {
    const { GMNetInferenceSession } = await import('../gmnet-session.ts');
    const session = new GMNetInferenceSession();
    const result = await session.postprocess({ data: new Float32Array([-0.5, 0.5, 1.5]) }, 3, 1);
    expect([...result]).toEqual([0, 0, 0, 255, 127, 127, 127, 255, 255, 255, 255, 255]);
    const { getRecordedDiagnosticsEvents } = await import('../diagnostics-events.ts');
    expect(getRecordedDiagnosticsEvents()).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'makebetterjpegs-operation-warning', severity: 'warning', context: expect.objectContaining({ operation: 'quantize-gain-map', diagnosticCode: 'gain_map_values_clamped', message: expect.stringContaining('clamped') }) }),
      expect.objectContaining({ name: 'makebetterjpegs-instance-released', context: expect.objectContaining({ operation: 'quantize-gain-map' }) }),
    ]));
  });

  it('keeps flat gain maps valid while recording the engine warning', async () => {
    const { GMNetInferenceSession } = await import('../gmnet-session.ts');
    const result = await new GMNetInferenceSession().postprocess({ data: new Float32Array([0.5]) }, 1, 1);
    expect([...result]).toEqual([127, 127, 127, 255]);
    const { getRecordedDiagnosticsEvents } = await import('../diagnostics-events.ts');
    expect(getRecordedDiagnosticsEvents()).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'makebetterjpegs-operation-warning', context: expect.objectContaining({ message: expect.stringContaining('near-flat') }) }),
    ]));
  });

  it.each([NaN, Infinity, -Infinity])('rejects non-finite inference output %s with failure and release breadcrumbs', async value => {
    const { GMNetInferenceSession } = await import('../gmnet-session.ts');
    const session = new GMNetInferenceSession();
    await expect(Promise.resolve().then(() => session.postprocess({ data: new Float32Array([value]) }, 1, 1))).rejects.toThrow(/non-finite/);
    const { getRecordedDiagnosticsEvents } = await import('../diagnostics-events.ts');
    expect(getRecordedDiagnosticsEvents()).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'makebetterjpegs-operation-failed' }),
      expect.objectContaining({ name: 'makebetterjpegs-instance-released' }),
    ]));
  });

  it('rejects a mismatched inference shape with diagnostics', async () => {
    const { GMNetInferenceSession } = await import('../gmnet-session.ts');
    await expect(new GMNetInferenceSession().postprocess({ data: new Float32Array([0.5]) }, 2, 1))
      .rejects.toThrow('GMNet output shape mismatch: expected 2, got 1');
    const { getRecordedDiagnosticsEvents } = await import('../diagnostics-events.ts');
    expect(getRecordedDiagnosticsEvents()).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'makebetterjpegs-operation-failed', context: expect.objectContaining({ operation: 'quantize-gain-map' }) }),
      expect.objectContaining({ name: 'makebetterjpegs-instance-released', context: expect.objectContaining({ operation: 'quantize-gain-map' }) }),
    ]));
  });

});
