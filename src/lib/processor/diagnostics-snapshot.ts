import type {
  DiagnosticsInputFileSummary,
  DiagnosticsPipelineBreadcrumbSummary,
  DiagnosticsProcessingSnapshot,
} from '../diagnostics.ts';
import type { OfflineReadinessState } from '../offline-readiness.ts';

type PipelineEvent = Record<string, any> | null;

/** Everything the processing snapshot reads from the editor's state. */
export interface ProcessingSnapshotInput {
  currentQueueId: number | null;
  queueIds: number[];
  latestPipelineEvent: PipelineEvent;
  pipelineExecutionProvider: string | null;
  gmnetCheckpointingMode: string | null;
  settingsVersion: number;
  rotation: number;
  inputFile: DiagnosticsInputFileSummary | null;
  documentHidden: boolean | null;
  lastPageHideAt: number | null;
  hadPendingAppUpdate: boolean;
  recentPipelineBreadcrumbs: DiagnosticsPipelineBreadcrumbSummary[];
}

function finiteOrNull(value: unknown): number | null {
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function nonEmptyStringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

export function buildProcessingDiagnosticsSnapshot(
  input: ProcessingSnapshotInput,
  extra: Partial<DiagnosticsProcessingSnapshot> = {},
): DiagnosticsProcessingSnapshot {
  const event = input.latestPipelineEvent;
  const queueIndex =
    input.currentQueueId === null ? -1 : input.queueIds.indexOf(input.currentQueueId);

  return {
    currentQueueId: input.currentQueueId,
    queueIndex: queueIndex >= 0 ? queueIndex : null,
    totalFiles: input.queueIds.length,
    currentStage: event?.stage || null,
    currentPhase: event?.phase || null,
    currentSubstage: nonEmptyStringOrNull(event?.substage),
    currentNote: nonEmptyStringOrNull(event?.note),
    currentElapsedMs: finiteOrNull(event?.elapsedMs),
    stageProgress: finiteOrNull(event?.stageProgress),
    pipelineId: typeof event?.pipelineId === 'string' ? event.pipelineId : null,
    pipelineExecutionProvider: input.pipelineExecutionProvider || null,
    gmnetMemoryMode: typeof event?.gmnetMemoryMode === 'string' ? event.gmnetMemoryMode : null,
    gmnetCheckpointingMode: input.gmnetCheckpointingMode,
    settingsVersion: input.settingsVersion,
    rotation: input.rotation,
    inputFile: input.inputFile,
    gmnetCheckpointTilesCompleted: event?.gmnetCheckpointTilesCompleted ?? null,
    gmnetCheckpointTilesTotal: event?.gmnetCheckpointTilesTotal ?? null,
    gmnetCheckpointResumed: event?.gmnetCheckpointResumed ?? null,
    documentHidden: input.documentHidden,
    lastPageHideAt: input.lastPageHideAt,
    hadPendingAppUpdate: input.hadPendingAppUpdate,
    storageQuotaBytes: null,
    storageUsageBytes: null,
    storageRemainingBytes: null,
    recentPipelineBreadcrumbs: input.recentPipelineBreadcrumbs,
    ...extra,
  };
}

export function buildInputDiagnosticsSummary(
  file: File | null,
): DiagnosticsInputFileSummary | null {
  if (!file) {
    return null;
  }
  return {
    mimeType: typeof file.type === 'string' && file.type ? file.type : null,
    fileSize: Number.isFinite(file.size) ? file.size : null,
    pixelWidth: null,
    pixelHeight: null,
  };
}

export function buildOfflineReadinessDiagnosticsSnapshot(
  state: OfflineReadinessState | null | undefined,
): OfflineReadinessState | null {
  if (!state || typeof state !== 'object') {
    return null;
  }
  const diagnostics = state.bundleDiagnostics;
  return {
    offlineReady: typeof state.offlineReady === 'boolean' ? state.offlineReady : undefined,
    bundleReady: typeof state.bundleReady === 'boolean' ? state.bundleReady : undefined,
    bundleState: typeof state.bundleState === 'string' ? state.bundleState : null,
    bundleLastValidatedAt: finiteOrNull(state.bundleLastValidatedAt),
    offlineReadinessAction:
      typeof state.offlineReadinessAction === 'string' ? state.offlineReadinessAction : null,
    offlineBundleActionInFlight:
      typeof state.offlineBundleActionInFlight === 'boolean'
        ? state.offlineBundleActionInFlight
        : undefined,
    offlineBundleActionError:
      typeof state.offlineBundleActionError === 'string' ? state.offlineBundleActionError : null,
    bundleError: typeof state.bundleError === 'string' ? state.bundleError : null,
    offlineBundleAssetCount: finiteOrNull(state.offlineBundleAssetCount),
    offlineBundleTotalBytes: finiteOrNull(state.offlineBundleTotalBytes),
    bundleDiagnostics:
      diagnostics && typeof diagnostics === 'object'
        ? {
            missingAssetCount: finiteOrNull(diagnostics.missingAssetCount),
            mismatchedAssetCount: finiteOrNull(diagnostics.mismatchedAssetCount),
            missingAssetIds: Array.isArray(diagnostics.missingAssetIds)
              ? diagnostics.missingAssetIds
              : null,
            mismatchedAssetIds: Array.isArray(diagnostics.mismatchedAssetIds)
              ? diagnostics.mismatchedAssetIds
              : null,
          }
        : null,
  };
}
