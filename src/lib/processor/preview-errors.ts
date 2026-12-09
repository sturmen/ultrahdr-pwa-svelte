export type PreviewErrorCategory =
  | 'jpegli-load-failed'
  | 'asset-fetch-failed'
  | 'preview-generation-failed';

const UNAVAILABLE_PREVIEW_SVG =
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' fill='#e8eef6'/><path d='M16 44l10-12 8 9 6-7 8 10H16z' fill='#92a5bb'/><circle cx='24' cy='22' r='5' fill='#b8c7d8'/></svg>";

export function summarizePreviewError(previewError: unknown): string {
  if (previewError instanceof Error && typeof previewError.message === 'string') {
    return previewError.message;
  }
  if (typeof previewError === 'string') {
    return previewError;
  }
  return 'Unknown error';
}

export function classifyPreviewError(previewError: unknown): PreviewErrorCategory {
  const message = summarizePreviewError(previewError).toLowerCase();
  if (message.includes('jpegli wasm module failed to load')) {
    return 'jpegli-load-failed';
  }
  if (message.includes('failed to fetch') || message.includes('network')) {
    return 'asset-fetch-failed';
  }
  return 'preview-generation-failed';
}

export function revokePreviewUrl(url: unknown): void {
  if (typeof url === 'string' && url.startsWith('blob:')) {
    URL.revokeObjectURL(url);
  }
}

export function createUnavailablePreviewBlob(): Blob {
  return new Blob([UNAVAILABLE_PREVIEW_SVG], { type: 'image/svg+xml' });
}
