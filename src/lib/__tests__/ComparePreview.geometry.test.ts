/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import ComparePreview from '../ui/ComparePreview.svelte';

const card = {
  queueId: 1,
  filename: 'wide.jpg',
  previewAlt: 'wide',
  sourcePreviewUrl: 'blob:source',
  comparePreviewUrl: 'blob:output',
  hasComparePreview: true,
};

type Size = { width: number; height: number };
let stageSize: Size;
let observers: Array<() => void> = [];

function photoBox(): HTMLElement {
  return screen.getByTestId('compare-photo');
}

function px(element: HTMLElement, property: 'left' | 'top' | 'width' | 'height'): number {
  return Number.parseFloat(element.style[property]);
}

async function loadImage(natural: Size) {
  const hdr = screen.getByTestId('preview-hdr') as HTMLImageElement;
  Object.defineProperty(hdr, 'naturalWidth', { configurable: true, value: natural.width });
  Object.defineProperty(hdr, 'naturalHeight', { configurable: true, value: natural.height });
  await fireEvent.load(hdr);
}

async function resizeStage(size: Size) {
  stageSize = size;
  observers.forEach((notify) => notify());
  await Promise.resolve();
}

beforeEach(() => {
  stageSize = { width: 400, height: 800 };
  observers = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly callback: () => void) {}
      observe() {
        observers.push(this.callback);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => stageSize.width);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => stageSize.height);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const isPhoto = this.dataset.testid === 'compare-photo';
    const left = isPhoto ? px(this, 'left') : 0;
    const top = isPhoto ? px(this, 'top') : 0;
    const width = isPhoto ? px(this, 'width') : stageSize.width;
    const height = isPhoto ? px(this, 'height') : stageSize.height;
    return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) };
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderPreview() {
  return render(ComparePreview, { card, loadOutputBlob: async () => null });
}

describe('ComparePreview divider geometry', () => {
  it('confines the photo, divider line and handle to the fitted photo rectangle', async () => {
    renderPreview();
    await loadImage({ width: 200, height: 100 });

    const photo = photoBox();
    expect([px(photo, 'left'), px(photo, 'top'), px(photo, 'width'), px(photo, 'height')]).toEqual([0, 300, 400, 200]);
    expect(photo).toContainElement(screen.getByTestId('compare-divider'));
    expect(photo).toContainElement(screen.getByTestId('compare-divider-line'));
    expect(photo).toContainElement(screen.getByTestId('preview-sdr'));
    expect(photo).toContainElement(screen.getByTestId('preview-hdr'));
  });

  it('keeps the badges and tools outside the photo rectangle', async () => {
    renderPreview();
    await loadImage({ width: 200, height: 100 });
    for (const element of [screen.getByText('SDR'), screen.getByText('HDR')]) {
      expect(photoBox()).not.toContainElement(element);
    }
  });

  it('maps pointer positions across the photo width only', async () => {
    renderPreview();
    await loadImage({ width: 100, height: 200 });
    await resizeStage({ width: 800, height: 400 });
    // Photo is 200 wide starting at x=300.
    expect(px(photoBox(), 'left')).toBe(300);
    expect(px(photoBox(), 'width')).toBe(200);

    const stage = photoBox().parentElement as HTMLElement;
    await fireEvent.pointerDown(stage, { clientX: 350, button: 0, pointerId: 1 });
    expect(screen.getByTestId('compare-divider')).toHaveAttribute('aria-valuenow', '25');
    await fireEvent.pointerMove(stage, { clientX: 100, pointerId: 1 });
    expect(screen.getByTestId('compare-divider')).toHaveAttribute('aria-valuenow', '0');
    await fireEvent.pointerMove(stage, { clientX: 700, pointerId: 1 });
    expect(screen.getByTestId('compare-divider')).toHaveAttribute('aria-valuenow', '100');
  });

  it('refits the photo rectangle when the area resizes', async () => {
    renderPreview();
    await loadImage({ width: 200, height: 100 });
    await resizeStage({ width: 1000, height: 300 });
    const photo = photoBox();
    expect([px(photo, 'left'), px(photo, 'top'), px(photo, 'width'), px(photo, 'height')]).toEqual([200, 0, 600, 300]);
  });

  it('uses the whole stage until the photo size is known', () => {
    renderPreview();
    const photo = photoBox();
    expect([px(photo, 'left'), px(photo, 'top'), px(photo, 'width'), px(photo, 'height')]).toEqual([0, 0, 400, 800]);
  });
});
