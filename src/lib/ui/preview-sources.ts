export interface PreviewCardLike {
  sourcePreviewUrl: string;
  comparePreviewUrl: string | null;
  hasComparePreview: boolean;
}

export interface PreviewSources {
  /** True when there is an output to compare against. */
  compare: boolean;
  hdrSrc: string;
  sdrSrc: string;
  /** True when the SDR side is the output drawn with `dynamic-range-limit: standard`. */
  sdrLimited: boolean;
}

/**
 * The HDR side is the output itself. The SDR side is the same output limited to
 * standard range where the browser supports it, otherwise the source preview.
 */
export function choosePreviewSources(
  card: PreviewCardLike,
  fullOutputUrl: string,
  supportsRangeLimit: boolean,
): PreviewSources {
  if (!card.hasComparePreview || !card.comparePreviewUrl) {
    return { compare: false, hdrSrc: card.sourcePreviewUrl, sdrSrc: card.sourcePreviewUrl, sdrLimited: false };
  }
  const hdrSrc = fullOutputUrl || card.comparePreviewUrl;
  return supportsRangeLimit
    ? { compare: true, hdrSrc, sdrSrc: hdrSrc, sdrLimited: true }
    : { compare: true, hdrSrc, sdrSrc: card.sourcePreviewUrl, sdrLimited: false };
}

export function supportsDynamicRangeLimit(): boolean {
  return typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
    ? CSS.supports('dynamic-range-limit', 'standard')
    : false;
}
