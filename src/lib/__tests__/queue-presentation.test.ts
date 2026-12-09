import { describe, expect, it } from 'vitest';
import {
  describeItem,
  itemDisplayState,
  saveAction,
  summarizeBatch,
  listStatus,
  captionDetail,
} from '../ui/queue-presentation.ts';
import { QUEUE_ITEM_STATES } from '../workflow-state';

function card(queueId: number, status: string, progressPercent: number | null = null) {
  return { queueId, status, filename: `IMG_${queueId}.HEIC`, progressPercent };
}

describe('item display state', () => {
  it('maps queue statuses to the states shown in the queue', () => {
    const saved = new Set([2]);
    expect(itemDisplayState(card(1, QUEUE_ITEM_STATES.QUEUED), saved)).toBe('waiting');
    expect(itemDisplayState(card(1, QUEUE_ITEM_STATES.PROCESSING), saved)).toBe('converting');
    expect(itemDisplayState(card(1, QUEUE_ITEM_STATES.COMPLETED), saved)).toBe('ready');
    expect(itemDisplayState(card(2, QUEUE_ITEM_STATES.COMPLETED), saved)).toBe('saved');
    expect(itemDisplayState(card(1, QUEUE_ITEM_STATES.STALE), saved)).toBe('outdated');
    expect(itemDisplayState(card(1, QUEUE_ITEM_STATES.FAILED), saved)).toBe('failed');
    expect(itemDisplayState(card(1, QUEUE_ITEM_STATES.CANCELLED), saved)).toBe('cancelled');
  });

  it('describes items for sighted and assistive users', () => {
    expect(describeItem(card(1, QUEUE_ITEM_STATES.PROCESSING, 60), new Set(), false)).toEqual({
      state: 'converting',
      status: 'Converting · 60%',
      badge: '60%',
      ariaLabel: 'IMG_1.HEIC, converting 60 percent',
    });
    expect(describeItem(card(4, QUEUE_ITEM_STATES.FAILED), new Set(), true).ariaLabel).toBe(
      'IMG_4.HEIC, failed, selected',
    );
    expect(describeItem(card(2, QUEUE_ITEM_STATES.COMPLETED), new Set([2]), false)).toMatchObject({
      status: 'Saved',
      badge: null,
      ariaLabel: 'IMG_2.HEIC, saved',
    });
    expect(describeItem(card(3, QUEUE_ITEM_STATES.PROCESSING), new Set(), false).status).toBe(
      'Converting',
    );
  });
});

describe('batch summary', () => {
  it('counts images when idle', () => {
    expect(summarizeBatch([card(1, QUEUE_ITEM_STATES.COMPLETED)], false)).toMatchObject({
      title: '1 image',
      subtitle: '',
      converting: false,
    });
    expect(
      summarizeBatch([card(1, QUEUE_ITEM_STATES.COMPLETED), card(2, QUEUE_ITEM_STATES.QUEUED)], false),
    ).toMatchObject({ title: '2 images', subtitle: '1 waiting' });
  });

  it('shows the converting position, failures and overall progress', () => {
    const summary = summarizeBatch(
      [
        card(1, QUEUE_ITEM_STATES.COMPLETED),
        card(2, QUEUE_ITEM_STATES.COMPLETED),
        card(3, QUEUE_ITEM_STATES.PROCESSING, 60),
        card(4, QUEUE_ITEM_STATES.FAILED),
      ],
      true,
    );
    expect(summary).toEqual({
      title: 'Converting 3 of 4',
      subtitle: '1 failed',
      converting: true,
      progressPercent: 90,
    });
  });

  it('reports failures after the batch stops', () => {
    expect(
      summarizeBatch([card(1, QUEUE_ITEM_STATES.COMPLETED), card(2, QUEUE_ITEM_STATES.FAILED)], false)
        .subtitle,
    ).toBe('1 failed');
  });
});

describe('save action', () => {
  it('saves all finished images and is disabled with none', () => {
    expect(saveAction([card(1, QUEUE_ITEM_STATES.QUEUED)])).toEqual({
      label: 'Save all',
      queueIds: [],
      enabled: false,
    });
    expect(
      saveAction([card(1, QUEUE_ITEM_STATES.COMPLETED), card(2, QUEUE_ITEM_STATES.PROCESSING)]),
    ).toEqual({ label: 'Save all', queueIds: [1], enabled: true });
  });

  it('names the finished count while others fail', () => {
    expect(
      saveAction([
        card(1, QUEUE_ITEM_STATES.COMPLETED),
        card(2, QUEUE_ITEM_STATES.STALE),
        card(3, QUEUE_ITEM_STATES.FAILED),
      ]),
    ).toEqual({ label: 'Save 2 finished', queueIds: [1, 2], enabled: true });
  });
});

describe('item detail lines', () => {
  const ready = { state: 'ready' as const, status: 'Ready' };

  it('adds the HDR strength to ready items with a generated gain map', () => {
    expect(listStatus(ready, { boostStops: 2.34, processingPath: 'generated' })).toBe('Ready · +2.3 stops');
    expect(listStatus(ready, { boostStops: 2.3, processingPath: 'preserved' })).toBe('Ready');
    expect(listStatus({ state: 'saved', status: 'Saved' }, { boostStops: 2, processingPath: 'generated' })).toBe('Saved');
  });

  it('describes the previewed image under it', () => {
    expect(
      captionDetail(ready, { boostStops: 2.3, processingPath: 'generated', bytes: 3.1 * 1024 * 1024 }),
    ).toBe('+2.3 stops · 3.1 MB');
    expect(captionDetail(ready, { boostStops: 2.3, processingPath: 'preserved', bytes: 524288 })).toBe(
      'Gain map kept · 0.5 MB',
    );
    expect(
      captionDetail({ state: 'converting', status: 'Converting · 60%' }, { boostStops: 2, processingPath: 'unknown' }),
    ).toBe('Converting · 60%');
  });
});
