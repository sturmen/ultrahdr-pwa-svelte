import { describe, expect, it } from 'vitest';
import { resolveLayoutMode, type ViewportFacts } from '../layout/layout-mode.ts';

function facts(overrides: Partial<ViewportFacts>): ViewportFacts {
  return {
    width: 390,
    height: 844,
    horizontalSegments: 1,
    verticalSegments: 1,
    posture: null,
    ...overrides,
  };
}

describe('resolveLayoutMode', () => {
  it('uses compact below 600 px', () => {
    expect(resolveLayoutMode(facts({ width: 390 }))).toBe('compact');
    expect(resolveLayoutMode(facts({ width: 599 }))).toBe('compact');
  });

  it('uses medium from 600 up to 1000 px', () => {
    expect(resolveLayoutMode(facts({ width: 600 }))).toBe('medium');
    expect(resolveLayoutMode(facts({ width: 820, height: 700 }))).toBe('medium');
    expect(resolveLayoutMode(facts({ width: 999 }))).toBe('medium');
  });

  it('uses expanded from 1000 px', () => {
    expect(resolveLayoutMode(facts({ width: 1000 }))).toBe('expanded');
    expect(resolveLayoutMode(facts({ width: 1280, height: 800 }))).toBe('expanded');
  });

  it('uses the unfolded two-pane layout for a vertical hinge at any width', () => {
    expect(resolveLayoutMode(facts({ width: 800, horizontalSegments: 2 }))).toBe('unfolded');
    expect(resolveLayoutMode(facts({ width: 1400, horizontalSegments: 2 }))).toBe('unfolded');
    expect(
      resolveLayoutMode(facts({ width: 752, horizontalSegments: 2, posture: 'folded' })),
    ).toBe('unfolded');
  });

  it('stacks for a horizontal hinge whether or not the posture is reported', () => {
    expect(resolveLayoutMode(facts({ width: 844, height: 800, verticalSegments: 2 }))).toBe(
      'half-open',
    );
    expect(
      resolveLayoutMode(facts({ width: 626, height: 890, verticalSegments: 2, posture: 'folded' })),
    ).toBe('half-open');
  });

  it('stacks a folded device that reports no segments', () => {
    expect(resolveLayoutMode(facts({ width: 844, height: 800, posture: 'folded' }))).toBe(
      'half-open',
    );
  });

  it('ignores a continuous posture', () => {
    expect(resolveLayoutMode(facts({ width: 844, posture: 'continuous' }))).toBe('medium');
  });
});
