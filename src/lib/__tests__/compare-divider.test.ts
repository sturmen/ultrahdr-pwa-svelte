import { describe, expect, it } from 'vitest';
import { containRect, dividerFromPointer, dividerFromKey } from '../ui/compare-divider.ts';
import { choosePreviewSources } from '../ui/preview-sources.ts';

describe('compare divider', () => {
  it('maps a pointer position inside the stage to a clamped percentage', () => {
    const rect = { left: 100, width: 400 };
    expect(dividerFromPointer(300, rect)).toBe(50);
    expect(dividerFromPointer(50, rect)).toBe(0);
    expect(dividerFromPointer(900, rect)).toBe(100);
    expect(dividerFromPointer(300, { left: 0, width: 0 })).toBeNull();
  });

  it('moves with arrow, page, home and end keys', () => {
    expect(dividerFromKey('ArrowLeft', 50)).toBe(45);
    expect(dividerFromKey('ArrowDown', 50)).toBe(45);
    expect(dividerFromKey('ArrowRight', 98)).toBe(100);
    expect(dividerFromKey('PageUp', 50)).toBe(70);
    expect(dividerFromKey('PageDown', 10)).toBe(0);
    expect(dividerFromKey('Home', 50)).toBe(0);
    expect(dividerFromKey('End', 50)).toBe(100);
    expect(dividerFromKey('Enter', 50)).toBeNull();
  });
});

describe('contain rect', () => {
  it('letterboxes a wide photo vertically', () => {
    expect(containRect({ width: 400, height: 800 }, { width: 200, height: 100 })).toEqual({
      left: 0,
      top: 300,
      width: 400,
      height: 200,
    });
  });

  it('pillarboxes a tall photo horizontally', () => {
    expect(containRect({ width: 800, height: 400 }, { width: 100, height: 200 })).toEqual({
      left: 300,
      top: 0,
      width: 200,
      height: 400,
    });
  });

  it('fills the box when the aspect ratios match', () => {
    expect(containRect({ width: 300, height: 200 }, { width: 3, height: 2 })).toEqual({
      left: 0,
      top: 0,
      width: 300,
      height: 200,
    });
  });

  it('falls back to the whole box until the photo size is known', () => {
    const box = { left: 0, top: 0, width: 300, height: 200 };
    expect(containRect({ width: 300, height: 200 }, { width: 0, height: 0 })).toEqual(box);
    expect(containRect({ width: 300, height: 200 }, { width: 10, height: 0 })).toEqual(box);
  });
});

describe('preview sources', () => {
  const card = {
    sourcePreviewUrl: 'blob:source',
    comparePreviewUrl: 'blob:output-preview',
    hasComparePreview: true,
  };

  it('compares the full output against its own SDR rendition where the browser can limit range', () => {
    expect(choosePreviewSources(card, 'blob:full', true)).toEqual({
      compare: true,
      hdrSrc: 'blob:full',
      sdrSrc: 'blob:full',
      sdrLimited: true,
    });
  });

  it('falls back to the source preview for the SDR side', () => {
    expect(choosePreviewSources(card, 'blob:full', false)).toMatchObject({
      sdrSrc: 'blob:source',
      sdrLimited: false,
    });
  });

  it('uses the output preview until the full output loads', () => {
    expect(choosePreviewSources(card, '', true)).toMatchObject({
      hdrSrc: 'blob:output-preview',
      sdrSrc: 'blob:output-preview',
    });
  });

  it('shows only the source before there is output', () => {
    expect(
      choosePreviewSources({ ...card, comparePreviewUrl: null, hasComparePreview: false }, '', true),
    ).toEqual({ compare: false, hdrSrc: 'blob:source', sdrSrc: 'blob:source', sdrLimited: false });
  });
});
