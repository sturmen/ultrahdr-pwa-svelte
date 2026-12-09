import { readable, type Readable } from 'svelte/store';
import {
  resolveLayoutMode,
  type DevicePosture,
  type LayoutMode,
  type ViewportFacts,
} from './layout-mode.ts';

const HORIZONTAL_SEGMENTS_QUERY = '(horizontal-viewport-segments: 2)';
const VERTICAL_SEGMENTS_QUERY = '(vertical-viewport-segments: 2)';
const FOLDED_QUERY = '(device-posture: folded)';
const QUERIES = [HORIZONTAL_SEGMENTS_QUERY, VERTICAL_SEGMENTS_QUERY, FOLDED_QUERY];

type SegmentRect = { x: number; y: number; width: number; height: number };
type PostureObject = EventTarget & { type?: string };
type ViewportWindow = Window & {
  viewport?: { segments?: SegmentRect[] | null };
  navigator: Navigator & { devicePosture?: PostureObject };
};

function matches(win: Window, query: string): boolean {
  return typeof win.matchMedia === 'function' && win.matchMedia(query).matches;
}

function segmentCounts(win: ViewportWindow): { horizontal: number; vertical: number } {
  if (matches(win, HORIZONTAL_SEGMENTS_QUERY)) {
    return { horizontal: 2, vertical: 1 };
  }
  if (matches(win, VERTICAL_SEGMENTS_QUERY)) {
    return { horizontal: 1, vertical: 2 };
  }
  const segments = win.viewport?.segments;
  if (!segments || segments.length !== 2) {
    return { horizontal: 1, vertical: 1 };
  }
  return segments[0].x !== segments[1].x
    ? { horizontal: 2, vertical: 1 }
    : { horizontal: 1, vertical: 2 };
}

function readPosture(win: ViewportWindow): DevicePosture {
  if (matches(win, FOLDED_QUERY)) {
    return 'folded';
  }
  const type = win.navigator?.devicePosture?.type;
  return type === 'folded' || type === 'continuous' ? type : null;
}

export function readViewportFacts(win: Window): ViewportFacts {
  const viewportWindow = win as ViewportWindow;
  const segments = segmentCounts(viewportWindow);
  return {
    width: win.innerWidth,
    height: win.innerHeight,
    horizontalSegments: segments.horizontal,
    verticalSegments: segments.vertical,
    posture: readPosture(viewportWindow),
  };
}

/** Calls `onChange` with fresh facts on resize, rotation, segment or posture change. */
export function observeViewportFacts(
  win: Window,
  onChange: (facts: ViewportFacts) => void,
): () => void {
  const notify = () => onChange(readViewportFacts(win));
  const disposers: Array<() => void> = [];
  win.addEventListener('resize', notify);
  disposers.push(() => win.removeEventListener('resize', notify));
  if (typeof win.matchMedia === 'function') {
    for (const query of QUERIES) {
      const list = win.matchMedia(query);
      list.addEventListener?.('change', notify);
      disposers.push(() => list.removeEventListener?.('change', notify));
    }
  }
  const posture = (win as ViewportWindow).navigator?.devicePosture;
  if (posture?.addEventListener) {
    posture.addEventListener('change', notify);
    disposers.push(() => posture.removeEventListener('change', notify));
  }
  return () => disposers.forEach((dispose) => dispose());
}

/** The current layout mode; emits only when the mode changes. */
export function createLayoutModeStore(win: Window): Readable<LayoutMode> {
  return readable<LayoutMode>(resolveLayoutMode(readViewportFacts(win)), (set) =>
    observeViewportFacts(win, (facts) => set(resolveLayoutMode(facts))),
  );
}
