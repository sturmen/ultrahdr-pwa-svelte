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

interface Size {
  width: number;
  height: number;
}

export interface Rect extends Size {
  left: number;
  top: number;
}

/**
 * Where a photo of `natural` size lands when fitted whole (`object-fit: contain`)
 * and centred in `box`. Until the photo size is known this is the whole box.
 */
export function containRect(box: Size, natural: Size): Rect {
  if (!(natural.width > 0 && natural.height > 0)) {
    return { left: 0, top: 0, width: box.width, height: box.height };
  }
  const scale = Math.min(box.width / natural.width, box.height / natural.height);
  const width = natural.width * scale;
  const height = natural.height * scale;
  return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height };
}
