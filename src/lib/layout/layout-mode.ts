/**
 * Layout rules from docs/design/README.md. The layout follows the viewport,
 * not the device: hinge direction first, then width.
 */
export type LayoutMode = 'compact' | 'medium' | 'expanded' | 'unfolded' | 'half-open';

export type DevicePosture = 'continuous' | 'folded' | null;

export interface ViewportFacts {
  width: number;
  height: number;
  /** Segments side by side (a vertical hinge). */
  horizontalSegments: number;
  /** Segments stacked (a horizontal hinge). */
  verticalSegments: number;
  posture: DevicePosture;
}

export const COMPACT_MAX_WIDTH = 600;
export const EXPANDED_MIN_WIDTH = 1000;

export function resolveLayoutMode(facts: ViewportFacts): LayoutMode {
  if (facts.horizontalSegments >= 2) {
    return 'unfolded';
  }
  if (facts.verticalSegments >= 2 || facts.posture === 'folded') {
    return 'half-open';
  }
  if (facts.width < COMPACT_MAX_WIDTH) {
    return 'compact';
  }
  return facts.width < EXPANDED_MIN_WIDTH ? 'medium' : 'expanded';
}

export function isHingeLayout(mode: LayoutMode): boolean {
  return mode === 'unfolded' || mode === 'half-open';
}
