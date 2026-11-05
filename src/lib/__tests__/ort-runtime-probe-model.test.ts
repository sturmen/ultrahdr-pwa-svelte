/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest';
import * as ort from 'onnxruntime-node';
import { ORT_RUNTIME_PROBE_MODEL } from '../ort-runtime-probe-model.ts';

describe('ORT runtime probe model', () => {
  it('is a valid single-value Identity graph', async () => {
    const session = await ort.InferenceSession.create(ORT_RUNTIME_PROBE_MODEL, { logSeverityLevel: 3 });
    const { y } = await session.run({ x: new ort.Tensor('float32', new Float32Array([1.5]), [1]) });
    expect(Array.from(y.data as Float32Array)).toEqual([1.5]);
    await session.release();
  });
});
