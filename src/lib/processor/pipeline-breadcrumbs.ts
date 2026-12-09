import type { DiagnosticsPipelineBreadcrumbSummary } from '../diagnostics.ts';

/** Loose shape of a pipeline progress event as emitted by the processing runtime. */
export type PipelineEventLike = Record<string, unknown> | null | undefined;

const RECORDED_PHASES = new Set([
  'pipeline-start',
  'pipeline-complete',
  'pipeline-error',
  'stage-start',
  'stage-complete',
  'stage-error',
]);

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function finiteNumber(value: unknown): number | null {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

export function buildPipelineBreadcrumbSummary(
  event: PipelineEventLike,
): DiagnosticsPipelineBreadcrumbSummary {
  return {
    phase: nonEmptyString(event?.phase),
    stage: nonEmptyString(event?.stage),
    substage: nonEmptyString(event?.substage),
    note: nonEmptyString(event?.note),
    stageProgress: finiteNumber(event?.stageProgress),
    elapsedMs: finiteNumber(event?.elapsedMs),
  };
}

export function shouldRecordPipelineBreadcrumb(
  summary: DiagnosticsPipelineBreadcrumbSummary,
): boolean {
  return (summary.phase !== null && RECORDED_PHASES.has(summary.phase)) || summary.substage !== null;
}

export function pipelineBreadcrumbKey(
  event: PipelineEventLike,
  summary: DiagnosticsPipelineBreadcrumbSummary,
): string {
  return JSON.stringify([
    summary.phase,
    summary.stage,
    summary.substage,
    summary.note,
    event?.processingPath || null,
    event?.gmnetExecutionProvider || null,
    event?.gmnetMemoryMode || null,
    event?.gmnetCheckpointTilesCompleted ?? null,
    event?.gmnetCheckpointTilesTotal ?? null,
    event?.gmnetCheckpointResumed ?? null,
    summary.stageProgress,
  ]);
}

export function buildPipelineBreadcrumbPayload(
  event: PipelineEventLike,
  summary: DiagnosticsPipelineBreadcrumbSummary,
) {
  const isError = summary.phase === 'pipeline-error' || summary.phase === 'stage-error';
  return {
    type: 'pipeline-breadcrumb' as const,
    phase: summary.phase,
    severity: isError ? ('error' as const) : ('info' as const),
    pipelineId: typeof event?.pipelineId === 'string' ? event.pipelineId : null,
    stage: summary.stage,
    substage: summary.substage,
    note: summary.note,
    stageProgress: summary.stageProgress,
    fileIndex: finiteNumber(event?.fileIndex),
    totalFiles: finiteNumber(event?.totalFiles),
    elapsedMs: finiteNumber(event?.elapsedMs),
    processingPath: event?.processingPath || null,
    gmnetExecutionProvider: event?.gmnetExecutionProvider || null,
    gmnetMemoryMode: event?.gmnetMemoryMode || null,
    gmnetCheckpointTilesCompleted: event?.gmnetCheckpointTilesCompleted ?? null,
    gmnetCheckpointTilesTotal: event?.gmnetCheckpointTilesTotal ?? null,
    gmnetCheckpointResumed: event?.gmnetCheckpointResumed ?? null,
    error: event?.error && typeof event.error === 'object' ? event.error : null,
  };
}
