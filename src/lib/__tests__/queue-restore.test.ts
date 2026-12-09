import { describe, expect, it, vi } from 'vitest';
import {
  inferWorkflowStateFromQueue,
  restoreQueueFromSnapshot,
  summarizeQueueRestore,
} from '../processor/queue-restore.ts';
import { QUEUE_ITEM_STATES, WORKFLOW_STATES } from '../workflow-state';
import { INPUT_PREVIEW_PLACEHOLDER_URL } from '../input-preview.ts';

function item(id: number, status: string, extra = {}) {
  return { id, name: `f${id}.jpg`, status, settingsVersion: 1, error: null, processingPath: 'unknown', ...extra };
}

function deps(overrides = {}) {
  let urlCount = 0;
  return {
    getQueueInputFile: vi.fn(async (id: number) => (id === 3 ? null : new File(['x'], `f${id}.jpg`))),
    getQueuePreviewBlob: vi.fn(async (id: number) => (id === 1 ? new Blob(['p']) : null)),
    getQueueOutputPreviewBlob: vi.fn(async () => new Blob(['out'])),
    storeQueuePreviewBlob: vi.fn(async () => {}),
    resolvePreviewTask: vi.fn(async () => ({ status: 'pending' as const, promise: Promise.resolve(new Blob()) })),
    createObjectUrl: () => `blob:${++urlCount}`,
    rotation: 90,
    ...overrides,
  };
}

describe('queue restore', () => {
  it('summarizes resumed and missing counts', () => {
    expect(summarizeQueueRestore(2, 1)).toBe('Resumed 2 • 1 missing');
    expect(summarizeQueueRestore(0, 0)).toBe('');
  });

  it('infers the workflow state from item statuses', () => {
    expect(inferWorkflowStateFromQueue([])).toBe(WORKFLOW_STATES.EMPTY);
    expect(inferWorkflowStateFromQueue([item(1, QUEUE_ITEM_STATES.PROCESSING)])).toBe(
      WORKFLOW_STATES.QUEUE_READY,
    );
    expect(inferWorkflowStateFromQueue([item(1, QUEUE_ITEM_STATES.FAILED)])).toBe(
      WORKFLOW_STATES.ERROR_RECOVERABLE,
    );
    expect(inferWorkflowStateFromQueue([item(1, QUEUE_ITEM_STATES.STALE)])).toBe(
      WORKFLOW_STATES.PROCESSING_DONE,
    );
    expect(inferWorkflowStateFromQueue([item(1, QUEUE_ITEM_STATES.CANCELLED)])).toBe(
      WORKFLOW_STATES.EMPTY,
    );
  });

  it('requeues interrupted work, restores finished results and fails items whose input is gone', async () => {
    const restored = await restoreQueueFromSnapshot(
      {
        queue: [
          item(1, QUEUE_ITEM_STATES.COMPLETED),
          item(2, QUEUE_ITEM_STATES.PROCESSING),
          item(3, QUEUE_ITEM_STATES.QUEUED),
        ],
      },
      deps(),
    );
    expect(restored.queue.map((entry) => entry.status)).toEqual([
      QUEUE_ITEM_STATES.COMPLETED,
      QUEUE_ITEM_STATES.QUEUED,
      QUEUE_ITEM_STATES.FAILED,
    ]);
    expect(restored.queue[2].error).toBe('Restore failed: input missing');
    expect(restored.queue[2].inputPreviewUrl).toBe(INPUT_PREVIEW_PLACEHOLDER_URL);
    expect(restored.queue[0].result).toMatchObject({ persisted: true });
    expect(restored.results).toEqual([
      expect.objectContaining({ queueId: 1, originalName: 'f1.jpg', rotation: 90 }),
    ]);
    expect(restored.resumedCount).toBe(1);
    expect(restored.missingCount).toBe(1);
    expect(restored.deferredPreviews.map((entry) => entry.queueId)).toEqual([2]);
  });
});
