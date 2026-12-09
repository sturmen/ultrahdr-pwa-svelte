import { describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { createLayoutModeStore, observeViewportFacts, readViewportFacts } from '../layout/viewport-facts.ts';

type Listener = () => void;

function fakeWindow(options: {
  width: number;
  height: number;
  matches?: Record<string, boolean>;
  segments?: Array<{ x: number; y: number; width: number; height: number }>;
  posture?: string;
}) {
  const mediaListeners = new Map<string, Set<Listener>>();
  const windowListeners = new Map<string, Set<Listener>>();
  const postureListeners = new Set<Listener>();
  const state = { ...options, matches: { ...(options.matches ?? {}) } };
  const win = {
    get innerWidth() {
      return state.width;
    },
    get innerHeight() {
      return state.height;
    },
    matchMedia: (query: string) => ({
      get matches() {
        return Boolean(state.matches[query]);
      },
      addEventListener: (_: string, listener: Listener) => {
        if (!mediaListeners.has(query)) mediaListeners.set(query, new Set());
        mediaListeners.get(query)!.add(listener);
      },
      removeEventListener: (_: string, listener: Listener) => mediaListeners.get(query)?.delete(listener),
    }),
    addEventListener: (type: string, listener: Listener) => {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type)!.add(listener);
    },
    removeEventListener: (type: string, listener: Listener) => windowListeners.get(type)?.delete(listener),
    viewport: state.segments ? { segments: state.segments } : undefined,
    navigator: {
      devicePosture: state.posture
        ? {
            get type() {
              return state.posture;
            },
            addEventListener: (_: string, listener: Listener) => postureListeners.add(listener),
            removeEventListener: (_: string, listener: Listener) => postureListeners.delete(listener),
          }
        : undefined,
    },
  };
  return {
    win: win as unknown as Window,
    state,
    fireMedia(query: string, value: boolean) {
      state.matches[query] = value;
      mediaListeners.get(query)?.forEach((listener) => listener());
    },
    resize(width: number, height: number) {
      state.width = width;
      state.height = height;
      windowListeners.get('resize')?.forEach((listener) => listener());
    },
    firePosture(value: string) {
      state.posture = value;
      postureListeners.forEach((listener) => listener());
    },
    listenerCount: () =>
      [...mediaListeners.values(), ...windowListeners.values(), postureListeners].reduce(
        (total, set) => total + set.size,
        0,
      ),
  };
}

describe('viewport facts', () => {
  it('reads segment and posture media features', () => {
    const { win } = fakeWindow({
      width: 800,
      height: 844,
      matches: {
        '(horizontal-viewport-segments: 2)': true,
        '(device-posture: folded)': true,
      },
    });
    expect(readViewportFacts(win)).toEqual({
      width: 800,
      height: 844,
      horizontalSegments: 2,
      verticalSegments: 1,
      posture: 'folded',
    });
  });

  it('falls back to the Viewport Segments API and the posture object', () => {
    const { win } = fakeWindow({
      width: 844,
      height: 800,
      segments: [
        { x: 0, y: 0, width: 844, height: 392 },
        { x: 0, y: 408, width: 844, height: 392 },
      ],
      posture: 'continuous',
    });
    expect(readViewportFacts(win)).toMatchObject({
      horizontalSegments: 1,
      verticalSegments: 2,
      posture: 'continuous',
    });
  });

  it('notifies on resize, media and posture changes and cleans up', () => {
    const fake = fakeWindow({ width: 390, height: 844, posture: 'continuous' });
    const onChange = vi.fn();
    const dispose = observeViewportFacts(fake.win, onChange);
    fake.resize(820, 700);
    fake.fireMedia('(vertical-viewport-segments: 2)', true);
    fake.firePosture('folded');
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ width: 820, verticalSegments: 2, posture: 'folded' }),
    );
    dispose();
    expect(fake.listenerCount()).toBe(0);
  });

  it('exposes the resolved layout as a store that re-flows live', () => {
    const fake = fakeWindow({ width: 390, height: 844 });
    const store = createLayoutModeStore(fake.win);
    const seen: string[] = [];
    const unsubscribe = store.subscribe((mode) => seen.push(mode));
    fake.resize(1280, 800);
    fake.fireMedia('(horizontal-viewport-segments: 2)', true);
    fake.fireMedia('(horizontal-viewport-segments: 2)', false);
    fake.resize(820, 700);
    expect(seen).toEqual(['compact', 'expanded', 'unfolded', 'expanded', 'medium']);
    expect(get(store)).toBe('medium');
    unsubscribe();
    expect(fake.listenerCount()).toBe(0);
  });
});
