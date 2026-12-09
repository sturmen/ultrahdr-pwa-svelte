import { describe, expect, it } from 'vitest';
import {
  clampPan,
  clampZoomScale,
  classifySwipe,
  isDoubleTap,
  touchDistance,
  VIEWER_MAX_ZOOM_SCALE,
} from '../ui/viewer-gestures.ts';

describe('viewer gestures', () => {
  it('clamps zoom to [1, max] and snaps below 1 to 1', () => {
    expect(clampZoomScale(0.5)).toBe(1);
    expect(clampZoomScale(2)).toBe(2);
    expect(clampZoomScale(99)).toBe(VIEWER_MAX_ZOOM_SCALE);
  });

  it('keeps panning inside the zoomed overflow', () => {
    expect(clampPan(500, -500, 2, { width: 100, height: 200 })).toEqual({ x: 50, y: -100 });
    expect(clampPan(10, 10, 1, { width: 100, height: 100 })).toEqual({ x: 0, y: 0 });
  });

  it('measures two-finger distance', () => {
    expect(touchDistance([{ clientX: 0, clientY: 0 }, { clientX: 3, clientY: 4 }])).toBe(5);
    expect(touchDistance([{ clientX: 0, clientY: 0 }])).toBeNull();
  });

  it('detects double taps by time and distance', () => {
    expect(isDoubleTap({ time: 1000, x: 0, y: 0 }, { time: 1200, x: 10, y: 10 })).toBe(true);
    expect(isDoubleTap({ time: 1000, x: 0, y: 0 }, { time: 1400, x: 0, y: 0 })).toBe(false);
    expect(isDoubleTap({ time: 1000, x: 0, y: 0 }, { time: 1100, x: 40, y: 0 })).toBe(false);
  });

  it('classifies horizontal swipes and ignores short or vertical ones', () => {
    expect(classifySwipe({ x: 100, y: 0 }, { x: 20, y: 10 })).toBe('next');
    expect(classifySwipe({ x: 20, y: 0 }, { x: 100, y: 10 })).toBe('previous');
    expect(classifySwipe({ x: 0, y: 0 }, { x: 30, y: 0 })).toBeNull();
    expect(classifySwipe({ x: 0, y: 0 }, { x: 60, y: 90 })).toBeNull();
    expect(classifySwipe({ x: 0, y: 0 }, { x: 200, y: 100 })).toBeNull();
  });
});
