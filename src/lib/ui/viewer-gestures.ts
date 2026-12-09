export const VIEWER_ZOOM_SCALE = 2.5;
export const VIEWER_MIN_ZOOM_SCALE = 1;
export const VIEWER_MAX_ZOOM_SCALE = 4;
const SWIPE_THRESHOLD_PX = 48;
const VERTICAL_GUARD_PX = 80;
const DOUBLE_TAP_DELAY_MS = 300;
const DOUBLE_TAP_DISTANCE_PX = 24;

type Point = { x: number; y: number };
type Tap = Point & { time: number };
type TouchPoint = { clientX: number; clientY: number };

export function clampZoomScale(scale: number): number {
  const bounded = Math.max(VIEWER_MIN_ZOOM_SCALE, Math.min(VIEWER_MAX_ZOOM_SCALE, scale));
  return bounded > 1 ? bounded : 1;
}

export function clampPan(
  x: number,
  y: number,
  scale: number,
  viewport: { width: number; height: number },
): Point {
  const maxX = Math.max(0, (viewport.width * scale - viewport.width) / 2);
  const maxY = Math.max(0, (viewport.height * scale - viewport.height) / 2);
  return {
    x: Math.max(-maxX, Math.min(maxX, x)),
    y: Math.max(-maxY, Math.min(maxY, y)),
  };
}

export function touchDistance(touches: ArrayLike<TouchPoint> | null | undefined): number | null {
  if (!touches || touches.length < 2) return null;
  return Math.hypot(touches[1].clientX - touches[0].clientX, touches[1].clientY - touches[0].clientY);
}

export function isDoubleTap(previous: Tap, current: Tap): boolean {
  const deltaTime = current.time - previous.time;
  const nearby = Math.hypot(current.x - previous.x, current.y - previous.y) <= DOUBLE_TAP_DISTANCE_PX;
  return deltaTime >= 0 && deltaTime <= DOUBLE_TAP_DELAY_MS && nearby;
}

/** A horizontal swipe right shows the previous image; left shows the next. */
export function classifySwipe(start: Point, end: Point): 'previous' | 'next' | null {
  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;
  if (Math.abs(deltaX) < SWIPE_THRESHOLD_PX) return null;
  if (Math.abs(deltaX) <= Math.abs(deltaY)) return null;
  if (Math.abs(deltaY) > VERTICAL_GUARD_PX) return null;
  return deltaX > 0 ? 'previous' : 'next';
}
