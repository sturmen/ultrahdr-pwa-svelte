/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  PIPELINE_HISTORY_KEY,
  PIPELINE_PROGRESS_EVENT,
  PIPELINE_STATE_KEY,
  createPipelineTelemetry,
} from '../pipeline-telemetry.js';

describe('pipeline-telemetry', () => {
  beforeEach(() => {
    (window as Window & Record<string, unknown>)[PIPELINE_STATE_KEY] = undefined;
    (window as Window & Record<string, unknown>)[PIPELINE_HISTORY_KEY] = [];
  });

  it('publishes pipeline lifecycle events to callback and window state', async () => {
    const onProgress = vi.fn();
    const telemetry = createPipelineTelemetry({
      fileName: 'example.jpg',
      onProgress,
    });

    await telemetry.runStage('sample-stage', async () => 'ok');
    telemetry.complete({ outputBytes: 123 });

    expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({
      phase: 'pipeline-start',
      stage: 'pipeline',
      fileName: 'example.jpg',
    }));

    expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({
      phase: 'stage-complete',
      stage: 'sample-stage',
    }));

    expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({
      phase: 'pipeline-complete',
      outputBytes: 123,
    }));

    expect((window as Window & Record<string, unknown>)[PIPELINE_STATE_KEY]).toEqual(
      expect.objectContaining({
        phase: 'pipeline-complete',
      }),
    );

    expect(
      ((window as Window & Record<string, unknown>)[PIPELINE_HISTORY_KEY] as unknown[]).length,
    ).toBeGreaterThan(0);
  });

  it('publishes stage error and pipeline error payloads', async () => {
    const telemetry = createPipelineTelemetry({ fileName: 'broken.jpg' });

    await expect(
      telemetry.runStage('explode', async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    telemetry.fail(new Error('pipeline failed'));

    expect((window as Window & Record<string, unknown>)[PIPELINE_HISTORY_KEY]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ phase: 'stage-error', stage: 'explode' }),
        expect.objectContaining({ phase: 'pipeline-error', stage: 'pipeline' }),
      ]),
    );
  });

  it('bounds error stacks so data: module URLs cannot overflow persisted diagnostics', async () => {
    const onProgress = vi.fn();
    const telemetry = createPipelineTelemetry({ fileName: 'big.HIF', onProgress });
    const error = new Error('Aborted()');
    const dataUrl = `data:text/javascript;charset=utf-8,${'var%20x%3D1%3B'.repeat(200_000)}`;
    error.stack = `nA@${dataUrl}:1:6756\nSe@${dataUrl}:1:9000\nrun@http://localhost/assets/core.js:1:2`;

    await expect(telemetry.runStage('preprocess-file', async () => { throw error; })).rejects.toThrow('Aborted()');

    const stageError = onProgress.mock.calls.map(([event]) => event).find((event) => event.phase === 'stage-error');
    expect(stageError.error.stack.length).toBeLessThanOrEqual(2000);
    expect(stageError.error.stack).toContain('nA@data:…');
    expect(stageError.error.stack).toContain('run@http://localhost/assets/core.js:1:2');
  });

  it('dispatches a browser event for observers', () => {
    const listener = vi.fn();
    window.addEventListener(PIPELINE_PROGRESS_EVENT, listener);

    const telemetry = createPipelineTelemetry({ fileName: 'evented.jpg' });
    telemetry.complete();

    expect(listener).toHaveBeenCalled();

    window.removeEventListener(PIPELINE_PROGRESS_EVENT, listener);
  });

  it('emits granular stage progress events with normalized percentage', () => {
    const onProgress = vi.fn();
    const telemetry = createPipelineTelemetry({ onProgress });

    telemetry.emitStageProgress('generate-gain-map', 42.5, { note: 'Encoding gain map' });
    telemetry.emitStageProgress('generate-gain-map', 220);

    expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({
      phase: 'stage-progress',
      stage: 'generate-gain-map',
      stageProgress: 42.5,
      note: 'Encoding gain map',
    }));

    expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({
      phase: 'stage-progress',
      stage: 'generate-gain-map',
      stageProgress: 100,
    }));
  });
});
