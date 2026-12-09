import { describe, expect, it, vi } from 'vitest';
import {
  classifyPreviewError,
  createUnavailablePreviewBlob,
  revokePreviewUrl,
  summarizePreviewError,
} from '../processor/preview-errors.ts';

describe('preview error helpers', () => {
  it('summarizes errors of any shape', () => {
    expect(summarizePreviewError(new Error('bad'))).toBe('bad');
    expect(summarizePreviewError('text')).toBe('text');
    expect(summarizePreviewError(42)).toBe('Unknown error');
  });

  it('classifies loader and network failures', () => {
    expect(classifyPreviewError(new Error('JPEGli WASM module failed to load'))).toBe('jpegli-load-failed');
    expect(classifyPreviewError(new Error('Failed to fetch'))).toBe('asset-fetch-failed');
    expect(classifyPreviewError(new Error('decode'))).toBe('preview-generation-failed');
  });

  it('revokes only blob URLs', () => {
    const revoke = vi.fn();
    URL.revokeObjectURL = revoke;
    revokePreviewUrl('blob:abc');
    revokePreviewUrl('data:x');
    revokePreviewUrl(null);
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it('builds an SVG placeholder', () => {
    expect(createUnavailablePreviewBlob().type).toBe('image/svg+xml');
  });
});
