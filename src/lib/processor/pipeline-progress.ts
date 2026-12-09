import {
  estimatePipelineProgress,
  getStageLabel,
  toBatchProgress,
} from '../image-processor-progress.ts';
import type { PipelineEventLike } from './pipeline-breadcrumbs.ts';

export type ProcessingPathKind = 'unknown' | 'generated' | 'preserved';

/** Progress-UI state derived from the stream of pipeline events for the active item. */
export interface PipelineProgressState {
  overallProgress: number;
  currentFileProgress: number;
  stageProgress: number;
  statusLabel: string;
  statusNote: string;
  executionProvider: string | null;
  fileLabel: string;
  fileName: string;
  activeFileIndex: number | null;
  aiModelVisible: boolean;
  aiModelMessage: string;
  aiModelProgress: number;
  currentProcessingPath: ProcessingPathKind;
  lastCompletedProcessingPath: ProcessingPathKind;
}

export interface PipelineItemProgress {
  stage: string;
  label: string;
  percent: number;
  visible: true;
}

export interface PipelineProgressContext {
  runtimeExecutionProvider: unknown;
  queueItemName: (index: number) => string | undefined;
}

export interface PipelineProgressUpdate {
  state: PipelineProgressState;
  /** Provider named by this event, if any. */
  resolvedExecutionProvider: string | null;
  /** Path newly determined by this event; null when unchanged. */
  detectedPath: ProcessingPathKind | null;
  /** New per-item progress; null clears it; undefined leaves it unchanged. */
  itemProgress: PipelineItemProgress | null | undefined;
}

const GENERATED_STAGES = new Set(['constrain-sdr-image', 'prepare-gmnet-input', 'generate-gain-map']);
const SETTLED_PHASES = new Set(['pipeline-complete', 'pipeline-error']);
const ITEM_PROGRESS_PHASES = new Set(['stage-start', 'stage-progress', 'stage-complete']);
const ITEM_CLEAR_PHASES = new Set(['pipeline-complete', 'pipeline-error', 'stage-error']);

export function createPipelineProgressState(): PipelineProgressState {
  return {
    overallProgress: 0,
    currentFileProgress: 0,
    stageProgress: 0,
    statusLabel: 'Waiting to start',
    statusNote: '',
    executionProvider: null,
    fileLabel: '',
    fileName: '',
    activeFileIndex: null,
    aiModelVisible: false,
    aiModelMessage: '',
    aiModelProgress: 0,
    currentProcessingPath: 'unknown',
    lastCompletedProcessingPath: 'unknown',
  };
}

export function normalizeExecutionProvider(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  return value.trim().toLowerCase() || null;
}

export function normalizeProcessingPath(value: unknown): ProcessingPathKind {
  if (typeof value !== 'string') {
    return 'unknown';
  }
  const normalized = value.trim().toLowerCase();
  return normalized === 'generated' || normalized === 'preserved' ? normalized : 'unknown';
}

export function isAiModelDownloadNote(note: unknown): boolean {
  return /downloading ai/i.test(String(note || ''));
}

function resolveExecutionProviderFromEvent(event: PipelineEventLike): string | null {
  const fromField = normalizeExecutionProvider(event?.gmnetExecutionProvider);
  if (fromField) {
    return fromField;
  }
  const note = event?.note;
  if (typeof note !== 'string') {
    return null;
  }
  return normalizeExecutionProvider(/runtime:\s*([a-z0-9_-]+)/i.exec(note)?.[1] || null);
}

function clampPercent(value: unknown): number {
  return Math.max(0, Math.min(100, Number(value) || 0));
}

function hiddenAiModel(state: PipelineProgressState): PipelineProgressState {
  return { ...state, aiModelVisible: false, aiModelMessage: '', aiModelProgress: 0 };
}

function applyAiModelStatus(
  state: PipelineProgressState,
  event: PipelineEventLike,
  note: string,
): PipelineProgressState {
  const phase = event?.phase;
  let next = state;
  if (event?.stage === 'generate-gain-map') {
    if (phase === 'stage-complete' || phase === 'stage-error') {
      next = hiddenAiModel(next);
    } else if (phase === 'stage-progress') {
      next = note.toLowerCase().includes('fallback')
        ? hiddenAiModel(next)
        : {
            ...next,
            aiModelVisible: true,
            aiModelMessage: note || 'Running AI inference...',
            aiModelProgress: clampPercent(event?.stageProgress),
          };
    }
  }
  return SETTLED_PHASES.has(String(phase)) ? hiddenAiModel(next) : next;
}

function detectPath(
  state: PipelineProgressState,
  event: PipelineEventLike,
): ProcessingPathKind | null {
  const fromEvent = normalizeProcessingPath(event?.processingPath);
  if (fromEvent !== 'unknown') {
    return fromEvent;
  }
  const stage = typeof event?.stage === 'string' ? event.stage : '';
  return GENERATED_STAGES.has(stage) && state.currentProcessingPath === 'unknown'
    ? 'generated'
    : null;
}

/**
 * Folds one pipeline event into the progress-UI state. Pure: side effects
 * (queue item updates, backend restarts, diagnostics) are left to the caller.
 */
export function reducePipelineProgress(
  previous: PipelineProgressState,
  event: PipelineEventLike,
  context: PipelineProgressContext,
): PipelineProgressUpdate {
  const phase = event?.phase;
  const note = String(event?.note || '');
  const fileIndex = Number(event?.fileIndex);
  const totalFiles = Number(event?.totalFiles);
  const resolvedExecutionProvider = resolveExecutionProviderFromEvent(event);
  let state: PipelineProgressState = { ...previous };

  if (event?.stage !== 'generate-gain-map') {
    state.executionProvider = null;
  } else if (resolvedExecutionProvider) {
    state.executionProvider = resolvedExecutionProvider;
  } else if (!state.executionProvider) {
    state.executionProvider = normalizeExecutionProvider(context.runtimeExecutionProvider);
  }

  if (phase === 'pipeline-start') {
    state.currentProcessingPath = 'unknown';
  }
  const detectedPath = detectPath(state, event);
  if (detectedPath) {
    state.currentProcessingPath = detectedPath;
  }
  if (SETTLED_PHASES.has(String(phase)) && state.currentProcessingPath !== 'unknown') {
    state.lastCompletedProcessingPath = state.currentProcessingPath;
  }

  if (Number.isFinite(fileIndex) && fileIndex !== state.activeFileIndex) {
    state.activeFileIndex = fileIndex;
    state.currentFileProgress = 0;
  }

  state = applyAiModelStatus(state, event, note);

  state.currentFileProgress = estimatePipelineProgress(event ?? null, state.currentFileProgress);
  state.overallProgress = toBatchProgress(state.currentFileProgress, fileIndex, totalFiles);

  if (phase === 'stage-progress') {
    state.stageProgress = clampPercent(event?.stageProgress);
  } else if (phase === 'stage-complete' || phase === 'pipeline-complete') {
    state.stageProgress = 100;
  } else if (phase === 'stage-start') {
    state.stageProgress = 0;
  }

  state.statusLabel = getStageLabel(event?.stage, phase);
  state.statusNote =
    (event?.note as string) ||
    (phase === 'stage-progress' ? `${Math.round(state.stageProgress)}% of this stage complete` : '');

  const eventFileName = String(event?.fileName || '').trim();
  const queuedName = Number.isFinite(fileIndex) ? context.queueItemName(fileIndex) : undefined;
  if (eventFileName) {
    state.fileName = eventFileName;
  } else if (queuedName) {
    state.fileName = queuedName;
  }
  state.fileLabel =
    Number.isFinite(fileIndex) && Number.isFinite(totalFiles) && totalFiles > 0
      ? `File ${fileIndex + 1} of ${totalFiles}`
      : '';

  let itemProgress: PipelineItemProgress | null | undefined;
  if (ITEM_PROGRESS_PHASES.has(String(phase))) {
    itemProgress = {
      stage: String(event?.stage || 'pipeline'),
      label: String(event?.note || state.statusLabel || 'Processing'),
      percent: Math.round(clampPercent(state.currentFileProgress)),
      visible: true,
    };
  } else if (ITEM_CLEAR_PHASES.has(String(phase))) {
    itemProgress = null;
  }

  return { state, resolvedExecutionProvider, detectedPath, itemProgress };
}
