import { describe, expect, it } from 'vitest';
import {
  createPipelineProgressState,
  isAiModelDownloadNote,
  normalizeExecutionProvider,
  normalizeProcessingPath,
  reducePipelineProgress,
} from '../processor/pipeline-progress.ts';

const context = { runtimeExecutionProvider: null, queueItemName: () => undefined };

describe('pipeline progress reducer', () => {
  it('starts idle', () => {
    expect(createPipelineProgressState()).toMatchObject({
      overallProgress: 0,
      statusLabel: 'Waiting to start',
      currentProcessingPath: 'unknown',
      aiModelVisible: false,
    });
  });

  it('normalizes providers and processing paths', () => {
    expect(normalizeExecutionProvider(' WebGPU ')).toBe('webgpu');
    expect(normalizeExecutionProvider(3)).toBeNull();
    expect(normalizeProcessingPath('Preserved')).toBe('preserved');
    expect(normalizeProcessingPath('other')).toBe('unknown');
    expect(isAiModelDownloadNote('Downloading AI model')).toBe(true);
  });

  it('tracks stage progress, file label and per-item progress', () => {
    const { state, itemProgress } = reducePipelineProgress(
      createPipelineProgressState(),
      {
        phase: 'stage-progress',
        stage: 'decode-image-data',
        stageProgress: 40,
        fileIndex: 0,
        totalFiles: 2,
      },
      { ...context, queueItemName: () => 'a.jpg' },
    );
    expect(state.stageProgress).toBe(40);
    expect(state.fileLabel).toBe('File 1 of 2');
    expect(state.fileName).toBe('a.jpg');
    expect(state.statusNote).toBe('40% of this stage complete');
    expect(itemProgress).toMatchObject({ stage: 'decode-image-data', visible: true });
    expect(itemProgress?.percent).toBe(Math.round(state.currentFileProgress));
  });

  it('clears per-item progress when the pipeline settles', () => {
    const { itemProgress } = reducePipelineProgress(
      createPipelineProgressState(),
      { phase: 'pipeline-complete' },
      context,
    );
    expect(itemProgress).toBeNull();
    expect(
      reducePipelineProgress(createPipelineProgressState(), { phase: 'other' }, context)
        .itemProgress,
    ).toBeUndefined();
  });

  it('detects the processing path from events and from GMNet stages', () => {
    const fromEvent = reducePipelineProgress(
      createPipelineProgressState(),
      { phase: 'stage-start', processingPath: 'preserved' },
      context,
    );
    expect(fromEvent.detectedPath).toBe('preserved');
    expect(fromEvent.state.currentProcessingPath).toBe('preserved');

    const fromStage = reducePipelineProgress(
      createPipelineProgressState(),
      { phase: 'stage-start', stage: 'prepare-gmnet-input' },
      context,
    );
    expect(fromStage.detectedPath).toBe('generated');

    const again = reducePipelineProgress(
      fromStage.state,
      { phase: 'stage-start', stage: 'generate-gain-map' },
      context,
    );
    expect(again.detectedPath).toBeNull();
  });

  it('remembers the last completed path and resets the current one on pipeline start', () => {
    const generated = reducePipelineProgress(
      createPipelineProgressState(),
      { phase: 'stage-start', processingPath: 'generated' },
      context,
    ).state;
    const completed = reducePipelineProgress(generated, { phase: 'pipeline-complete' }, context);
    expect(completed.state.lastCompletedProcessingPath).toBe('generated');
    const restarted = reducePipelineProgress(completed.state, { phase: 'pipeline-start' }, context);
    expect(restarted.state.currentProcessingPath).toBe('unknown');
    expect(restarted.state.lastCompletedProcessingPath).toBe('generated');
  });

  it('shows the execution provider only during inference', () => {
    const inference = reducePipelineProgress(
      createPipelineProgressState(),
      { phase: 'stage-progress', stage: 'generate-gain-map', note: 'runtime: webgpu' },
      context,
    );
    expect(inference.state.executionProvider).toBe('webgpu');
    expect(inference.state.aiModelVisible).toBe(true);
    expect(inference.state.aiModelMessage).toBe('runtime: webgpu');

    const fallback = reducePipelineProgress(
      createPipelineProgressState(),
      { phase: 'stage-start', stage: 'generate-gain-map' },
      { ...context, runtimeExecutionProvider: 'WASM' },
    );
    expect(fallback.state.executionProvider).toBe('wasm');

    const after = reducePipelineProgress(
      inference.state,
      { phase: 'stage-start', stage: 'compress-components' },
      context,
    );
    expect(after.state.executionProvider).toBeNull();
    expect(after.resolvedExecutionProvider).toBeNull();
  });

  it('hides AI model status on fallback notes and stage completion', () => {
    const shown = reducePipelineProgress(
      createPipelineProgressState(),
      { phase: 'stage-progress', stage: 'generate-gain-map', note: 'Downloading AI model', stageProgress: 30 },
      context,
    ).state;
    expect(shown.aiModelProgress).toBe(30);
    expect(
      reducePipelineProgress(
        shown,
        { phase: 'stage-progress', stage: 'generate-gain-map', note: 'WASM fallback' },
        context,
      ).state.aiModelVisible,
    ).toBe(false);
    expect(
      reducePipelineProgress(shown, { phase: 'stage-complete', stage: 'generate-gain-map' }, context)
        .state.aiModelVisible,
    ).toBe(false);
  });

  it('resets per-file progress when the file index changes', () => {
    const first = reducePipelineProgress(
      createPipelineProgressState(),
      { phase: 'stage-complete', stage: 'finalize-output', fileIndex: 0, totalFiles: 2 },
      context,
    ).state;
    expect(first.currentFileProgress).toBeGreaterThan(0);
    const second = reducePipelineProgress(
      first,
      { phase: 'stage-start', stage: 'wasm-load', fileIndex: 1, totalFiles: 2 },
      context,
    ).state;
    expect(second.activeFileIndex).toBe(1);
    expect(second.currentFileProgress).toBeLessThan(first.currentFileProgress);
    expect(second.stageProgress).toBe(0);
  });
});
