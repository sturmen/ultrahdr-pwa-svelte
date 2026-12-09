import { describe, expect, it } from 'vitest';
import {
  buildInputDiagnosticsSummary,
  buildOfflineReadinessDiagnosticsSnapshot,
  buildProcessingDiagnosticsSnapshot,
} from '../processor/diagnostics-snapshot.ts';

const baseInput = {
  currentQueueId: 2,
  queueIds: [1, 2, 3],
  latestPipelineEvent: {
    stage: 'generate-gain-map',
    phase: 'stage-progress',
    substage: 'tile',
    note: 'n',
    elapsedMs: 5,
    stageProgress: 40,
    pipelineId: 'p',
    gmnetMemoryMode: 'checkpointed',
    gmnetCheckpointTilesCompleted: 1,
    gmnetCheckpointTilesTotal: 4,
  },
  pipelineExecutionProvider: 'webgpu',
  gmnetCheckpointingMode: 'force',
  settingsVersion: 3,
  rotation: 90,
  inputFile: null,
  documentHidden: false,
  lastPageHideAt: null,
  hadPendingAppUpdate: false,
  recentPipelineBreadcrumbs: [],
};

describe('diagnostics snapshot', () => {
  it('summarizes the active queue item and pipeline event', () => {
    expect(buildProcessingDiagnosticsSnapshot(baseInput)).toMatchObject({
      currentQueueId: 2,
      queueIndex: 1,
      totalFiles: 3,
      currentStage: 'generate-gain-map',
      currentSubstage: 'tile',
      stageProgress: 40,
      pipelineExecutionProvider: 'webgpu',
      gmnetMemoryMode: 'checkpointed',
      gmnetCheckpointingMode: 'force',
      gmnetCheckpointTilesTotal: 4,
      gmnetCheckpointResumed: null,
      storageQuotaBytes: null,
    });
  });

  it('reports no queue index when nothing is active and applies overrides', () => {
    const snapshot = buildProcessingDiagnosticsSnapshot(
      { ...baseInput, currentQueueId: null, latestPipelineEvent: null },
      { currentStage: 'queued' },
    );
    expect(snapshot.queueIndex).toBeNull();
    expect(snapshot.currentStage).toBe('queued');
    expect(snapshot.currentPhase).toBeNull();
  });

  it('summarizes an input file without reading its pixels', () => {
    const file = new File(['abc'], 'a.jpg', { type: 'image/jpeg' });
    expect(buildInputDiagnosticsSummary(file)).toEqual({
      mimeType: 'image/jpeg',
      fileSize: 3,
      pixelWidth: null,
      pixelHeight: null,
    });
    expect(buildInputDiagnosticsSummary(null)).toBeNull();
  });

  it('copies only bounded offline readiness fields', () => {
    expect(buildOfflineReadinessDiagnosticsSnapshot(null)).toBeNull();
    expect(
      buildOfflineReadinessDiagnosticsSnapshot({
        offlineReady: true,
        bundleState: 'ready',
        offlineBundleAssetCount: '7' as unknown as number,
        bundleDiagnostics: { missingAssetIds: ['a'], missingAssetCount: 1 },
      }),
    ).toMatchObject({
      offlineReady: true,
      bundleState: 'ready',
      offlineBundleAssetCount: 7,
      bundleError: null,
      bundleDiagnostics: { missingAssetIds: ['a'], missingAssetCount: 1, mismatchedAssetIds: null },
    });
  });
});
