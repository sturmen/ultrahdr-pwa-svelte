import { recordStorageDiagnostics } from '../diagnostics-events.ts';
import { INPUT_PREVIEW_PLACEHOLDER_URL } from '../input-preview.ts';
import { QUEUE_ITEM_STATES, WORKFLOW_STATES } from '../workflow-state';

export interface PersistedQueueItem {
  id: number;
  name: string;
  status: string;
  settingsVersion: number;
  error: string | null;
  processingPath: string;
}

export type PreviewTask =
  | { status: 'ready'; blob: Blob }
  | { status: 'pending'; promise: Promise<Blob> }
  | null;

export interface QueueRestoreDeps {
  getQueueInputFile: (id: number) => Promise<File | null>;
  getQueuePreviewBlob: (id: number) => Promise<Blob | null>;
  getQueueOutputPreviewBlob: (id: number) => Promise<Blob | null>;
  storeQueuePreviewBlob: (id: number, blob: Blob) => Promise<unknown>;
  resolvePreviewTask: (file: File) => Promise<PreviewTask>;
  createObjectUrl: (blob: Blob) => string;
  rotation: number;
}

export interface RestoredQueue {
  queue: Array<Record<string, any>>;
  results: Array<Record<string, any>>;
  resumedCount: number;
  missingCount: number;
  deferredPreviews: Array<{ queueId: number; promise: Promise<Blob> }>;
}

const PENDING = new Set<string>([QUEUE_ITEM_STATES.QUEUED, QUEUE_ITEM_STATES.PROCESSING]);
const FINISHED = new Set<string>([QUEUE_ITEM_STATES.COMPLETED, QUEUE_ITEM_STATES.STALE]);

export function summarizeQueueRestore(resumedCount: number, missingCount: number): string {
  const parts: string[] = [];
  if (resumedCount > 0) {
    parts.push(`Resumed ${resumedCount}`);
  }
  if (missingCount > 0) {
    parts.push(`${missingCount} missing`);
  }
  return parts.join(' • ');
}

export function inferWorkflowStateFromQueue(items: Array<{ status: string }>): string {
  if (!items.length) {
    return WORKFLOW_STATES.EMPTY;
  }
  if (items.some((item) => PENDING.has(item.status))) {
    return WORKFLOW_STATES.QUEUE_READY;
  }
  if (items.some((item) => item.status === QUEUE_ITEM_STATES.FAILED)) {
    return WORKFLOW_STATES.ERROR_RECOVERABLE;
  }
  if (items.some((item) => FINISHED.has(item.status))) {
    return WORKFLOW_STATES.PROCESSING_DONE;
  }
  return WORKFLOW_STATES.EMPTY;
}

export function createResultRecordFromQueueItem(
  queueItem: { id: number; name: string; settingsVersion: number; processingPath: string },
  blobSize: number,
  rotation: number,
) {
  return {
    originalName: queueItem.name,
    size: blobSize,
    index: queueItem.id,
    queueId: queueItem.id,
    settingsVersion: queueItem.settingsVersion,
    rotation,
    processingPath: queueItem.processingPath,
  };
}

async function resolveInputPreviewUrl(
  item: PersistedQueueItem,
  storedPreview: Blob | null,
  storedInput: File | null,
  deps: QueueRestoreDeps,
  deferredPreviews: RestoredQueue['deferredPreviews'],
): Promise<string> {
  if (storedPreview) {
    return deps.createObjectUrl(storedPreview);
  }
  if (!storedInput) {
    return INPUT_PREVIEW_PLACEHOLDER_URL;
  }
  const previewTask = await deps.resolvePreviewTask(storedInput);
  if (previewTask?.status === 'ready') {
    await deps.storeQueuePreviewBlob(item.id, previewTask.blob);
    return deps.createObjectUrl(previewTask.blob);
  }
  if (previewTask?.status === 'pending') {
    deferredPreviews.push({ queueId: item.id, promise: previewTask.promise });
  }
  return INPUT_PREVIEW_PLACEHOLDER_URL;
}

/** Rebuilds the in-memory queue from a persisted snapshot and the stored payloads. */
export async function restoreQueueFromSnapshot(
  snapshot: { queue: PersistedQueueItem[] },
  deps: QueueRestoreDeps,
): Promise<RestoredQueue> {
  const restored: RestoredQueue = {
    queue: [],
    results: [],
    resumedCount: 0,
    missingCount: 0,
    deferredPreviews: [],
  };

  for (const item of snapshot.queue) {
    const storedInput = await deps.getQueueInputFile(item.id);
    const storedPreview = await deps.getQueuePreviewBlob(item.id);
    const isFinished = FINISHED.has(item.status);
    const storedOutputPreview = isFinished ? await deps.getQueueOutputPreviewBlob(item.id) : null;

    if (PENDING.has(item.status) && !storedInput) {
      restored.missingCount += 1;
      restored.queue.push({
        id: item.id,
        file: null,
        name: item.name,
        status: QUEUE_ITEM_STATES.FAILED,
        settingsVersion: item.settingsVersion,
        error: 'Restore failed: input missing',
        processingPath: item.processingPath,
        inputPreviewUrl: storedPreview
          ? deps.createObjectUrl(storedPreview)
          : INPUT_PREVIEW_PLACEHOLDER_URL,
        outputPreviewUrl: null,
        result: null,
        progress: null,
      });
      continue;
    }

    const inputPreviewUrl = await resolveInputPreviewUrl(
      item,
      storedPreview,
      storedInput,
      deps,
      restored.deferredPreviews,
    );
    const outputPreviewUrl = storedOutputPreview ? deps.createObjectUrl(storedOutputPreview) : null;
    const status =
      item.status === QUEUE_ITEM_STATES.PROCESSING ? QUEUE_ITEM_STATES.QUEUED : item.status;
    const queueItem = {
      id: item.id,
      file: null,
      name: item.name,
      status,
      settingsVersion: item.settingsVersion,
      error: item.error,
      processingPath: item.processingPath,
      inputPreviewUrl,
      outputPreviewUrl,
      result: isFinished ? { previewUrl: outputPreviewUrl, size: 0, persisted: true } : null,
      progress: null,
    };

    if (status === QUEUE_ITEM_STATES.QUEUED) {
      restored.resumedCount += 1;
    }
    if (isFinished) {
      if (outputPreviewUrl) {
        recordStorageDiagnostics(globalThis, {
          type: 'queue-restored-from-persisted-previews',
          queueId: item.id,
          previewBytes: storedOutputPreview?.size ?? null,
          trigger: 'restore',
        });
      }
      restored.results.push(
        createResultRecordFromQueueItem(queueItem, storedOutputPreview?.size ?? 0, deps.rotation),
      );
    }
    restored.queue.push(queueItem);
  }

  return restored;
}
