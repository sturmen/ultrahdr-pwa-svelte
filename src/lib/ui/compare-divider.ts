const KEY_STEPS: Record<string, number> = {
  ArrowLeft: -5,
  ArrowDown: -5,
  ArrowRight: 5,
  ArrowUp: 5,
  PageDown: -20,
  PageUp: 20,
};

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/** Divider position (0 = all HDR, 100 = all SDR) for a pointer at `clientX`. */
export function dividerFromPointer(
  clientX: number,
  rect: { left: number; width: number },
): number | null {
  if (!(rect.width > 0)) return null;
  return clampPercent(((clientX - rect.left) / rect.width) * 100);
}

/** New divider position for a key press, or null when the key does not move it. */
export function dividerFromKey(key: string, current: number): number | null {
  if (key === 'Home') return 0;
  if (key === 'End') return 100;
  const step = KEY_STEPS[key];
  return step === undefined ? null : clampPercent(current + step);
}
