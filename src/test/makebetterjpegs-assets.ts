import { readFileSync } from 'node:fs';
import { vi } from 'vitest';

/** Real generated assets, served through the same fetch boundary as the PWA. */
export function makeBetterJpegsAssetResponse(input: RequestInfo | URL): Response | null {
  const url = String(input);
  if (url.includes('/assets/makebetterjpegs_factory.js')) {
    return new Response(readFileSync('engine/pkg/makebetterjpegs_factory.js', 'utf8'));
  }
  if (url.includes('/assets/makebetterjpegs_bg.wasm')) {
    return new Response(readFileSync('engine/pkg/makebetterjpegs_bg.wasm'));
  }
  return null;
}

export function installMakeBetterJpegsAssets(): void {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const response = makeBetterJpegsAssetResponse(input);
    if (response) return response;
    throw new Error(`Unexpected asset request: ${String(input)}`);
  }));
}
