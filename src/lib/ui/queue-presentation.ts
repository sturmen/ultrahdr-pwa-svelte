import { QUEUE_ITEM_STATES } from '../workflow-state';

export type ItemDisplayState =
  | 'waiting'
  | 'converting'
  | 'ready'
  | 'saved'
  | 'outdated'
  | 'failed'
  | 'cancelled';

export interface QueueCardLike {
  queueId: number;
  status: string;
  filename: string;
  progressPercent?: number | null;
}

export interface ItemDescription {
  state: ItemDisplayState;
  /** Status line in list rows. */
  status: string;
  /** Text drawn on the thumbnail, if any. */
  badge: string | null;
  ariaLabel: string;
}

const STATUS_TEXT: Record<ItemDisplayState, string> = {
  waiting: 'Waiting',
  converting: 'Converting',
  ready: 'Ready',
  saved: 'Saved',
  outdated: 'Outdated',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

export function itemDisplayState(card: QueueCardLike, savedIds: Set<number>): ItemDisplayState {
  switch (card.status) {
    case QUEUE_ITEM_STATES.PROCESSING:
      return 'converting';
    case QUEUE_ITEM_STATES.COMPLETED:
      return savedIds.has(card.queueId) ? 'saved' : 'ready';
    case QUEUE_ITEM_STATES.STALE:
      return 'outdated';
    case QUEUE_ITEM_STATES.FAILED:
      return 'failed';
    case QUEUE_ITEM_STATES.CANCELLED:
      return 'cancelled';
    default:
      return 'waiting';
  }
}

export function describeItem(
  card: QueueCardLike,
  savedIds: Set<number>,
  selected: boolean,
): ItemDescription {
  const state = itemDisplayState(card, savedIds);
  const percent = Number.isFinite(card.progressPercent) ? Number(card.progressPercent) : null;
  const hasPercent = state === 'converting' && percent !== null;
  const status = hasPercent ? `${STATUS_TEXT[state]} · ${percent}%` : STATUS_TEXT[state];
  const spoken = hasPercent ? `converting ${percent} percent` : STATUS_TEXT[state].toLowerCase();
  return {
    state,
    status,
    badge: hasPercent ? `${percent}%` : null,
    ariaLabel: `${card.filename}, ${spoken}${selected ? ', selected' : ''}`,
  };
}

function isFinished(card: QueueCardLike): boolean {
  return card.status === QUEUE_ITEM_STATES.COMPLETED || card.status === QUEUE_ITEM_STATES.STALE;
}

const SETTLED = new Set<string>([
  QUEUE_ITEM_STATES.COMPLETED,
  QUEUE_ITEM_STATES.STALE,
  QUEUE_ITEM_STATES.FAILED,
  QUEUE_ITEM_STATES.CANCELLED,
]);

export interface BatchSummary {
  title: string;
  subtitle: string;
  converting: boolean;
  progressPercent: number;
}

export function summarizeBatch(cards: QueueCardLike[], processing: boolean): BatchSummary {
  const total = cards.length;
  const failed = cards.filter((card) => card.status === QUEUE_ITEM_STATES.FAILED).length;
  const waiting = cards.filter((card) => card.status === QUEUE_ITEM_STATES.QUEUED).length;
  const currentIndex = cards.findIndex((card) => card.status === QUEUE_ITEM_STATES.PROCESSING);
  const settled = cards.filter((card) => SETTLED.has(card.status)).length;
  const currentFraction =
    currentIndex >= 0 ? Math.max(0, Math.min(100, cards[currentIndex].progressPercent ?? 0)) / 100 : 0;
  const converting = processing && currentIndex >= 0;
  const subtitleParts = [];
  if (failed > 0) subtitleParts.push(`${failed} failed`);
  if (!converting && waiting > 0) subtitleParts.push(`${waiting} waiting`);

  return {
    title: converting
      ? `Converting ${currentIndex + 1} of ${total}`
      : `${total} ${total === 1 ? 'image' : 'images'}`,
    subtitle: subtitleParts.join(' · '),
    converting,
    progressPercent: total > 0 ? Math.round(((settled + currentFraction) / total) * 100) : 0,
  };
}

export interface SaveAction {
  label: string;
  queueIds: number[];
  enabled: boolean;
}

/** "Save all" saves every finished image; while others fail it names the count. */
export function saveAction(cards: QueueCardLike[]): SaveAction {
  const finished = cards.filter(isFinished).map((card) => card.queueId);
  const failed = cards.some((card) => card.status === QUEUE_ITEM_STATES.FAILED);
  return {
    label: failed && finished.length > 0 ? `Save ${finished.length} finished` : 'Save all',
    queueIds: finished,
    enabled: finished.length > 0,
  };
}

export interface QueueListItem {
  queueId: number;
  filename: string;
  thumbUrl: string;
  state: ItemDisplayState;
  status: string;
  badge: string | null;
  ariaLabel: string;
}

interface DetailFacts {
  boostStops: number;
  processingPath: string;
  bytes?: number;
}

const FINISHED_STATES = new Set<ItemDisplayState>(['ready', 'saved', 'outdated']);

function stopsText(boostStops: number): string {
  return `+${boostStops.toFixed(1)} stops`;
}

/** Status line in list rows: ready items with a new gain map show its strength. */
export function listStatus(item: Pick<ItemDescription, 'state' | 'status'>, facts: DetailFacts): string {
  if (item.state === 'ready' && facts.processingPath !== 'preserved') {
    return `${item.status} · ${stopsText(facts.boostStops)}`;
  }
  return item.status;
}

/** Detail under the preview: output facts once finished, otherwise the item's status. */
export function captionDetail(item: Pick<ItemDescription, 'state' | 'status'>, facts: DetailFacts): string {
  if (!FINISHED_STATES.has(item.state)) {
    return item.status;
  }
  const parts: string[] = [];
  if (item.state === 'outdated') {
    parts.push('Outdated');
  } else {
    parts.push(facts.processingPath === 'preserved' ? 'Gain map kept' : stopsText(facts.boostStops));
  }
  if (Number.isFinite(facts.bytes)) {
    parts.push(`${(Number(facts.bytes) / 1024 / 1024).toFixed(1)} MB`);
  }
  return parts.join(' · ');
}
