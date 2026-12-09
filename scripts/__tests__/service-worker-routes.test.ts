import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { REQUIRED_RUNTIME_ASSET_DESCRIPTORS } from '../../src/lib/runtime-asset-definitions.ts';
import { buildRuntimeBundleCacheNames } from '../../src/lib/runtime-bundle-asset-map.ts';

const { routes } = vi.hoisted(() => ({
  routes: [] as Array<{
    matches: (context: { url: URL; request: Request }) => boolean;
    strategy: { cacheName: string; matchOptions?: CacheQueryOptions };
  }>,
}));
vi.mock('workbox-routing', () => ({
  registerRoute: (matches: typeof routes[number]['matches'], strategy: typeof routes[number]['strategy']) => {
    routes.push({ matches, strategy });
  },
}));
vi.mock('workbox-precaching', () => ({ cleanupOutdatedCaches: vi.fn(), precacheAndRoute: vi.fn() }));
vi.mock('workbox-strategies', () => {
  class Strategy {
    cacheName: string;
    matchOptions?: CacheQueryOptions;
    constructor(options: { cacheName: string; matchOptions?: CacheQueryOptions }) {
      this.cacheName = options.cacheName;
      this.matchOptions = options.matchOptions;
    }
  }
  return { CacheFirst: Strategy, StaleWhileRevalidate: Strategy };
});
vi.mock('workbox-expiration', () => ({ ExpirationPlugin: class {} }));

describe('service worker offline runtime routes', () => {
  let activate: (event: { waitUntil: (work: Promise<void[]>) => void }) => void;
  beforeAll(async () => {
    const listeners = vi.spyOn(self, 'addEventListener');
    await import('../../src/sw.ts');
    activate = listeners.mock.calls.find(([name]) => name === 'activate')![1] as unknown as typeof activate;
    listeners.mockRestore();
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each(REQUIRED_RUNTIME_ASSET_DESCRIPTORS.filter((asset) => asset.cacheKey))(
    'reads $id from the cache populated by bundle preparation',
    (asset) => {
      const url = new URL(asset.path, 'https://example.com/');
      const route = routes.find(({ matches }) => matches({ url, request: new Request(url) }));
      const caches = buildRuntimeBundleCacheNames(import.meta.env.VITE_APP_ASSET_VERSION || 'dev-unversioned-app');
      expect(route?.strategy.cacheName).toBe(caches[asset.cacheKey!]);
      if (asset.cacheKey === 'onnxWasmAssets') {
        // Module imports add Origin; bundle fetches do not. These immutable
        // assets must still match when the preview server sends Vary: Origin.
        expect(route?.strategy.matchOptions).toEqual({ ignoreVary: true });
      }
    },
  );

  it('keeps current engine and native codec assets while pruning their old versions', async () => {
    const cacheNames = buildRuntimeBundleCacheNames(import.meta.env.VITE_APP_ASSET_VERSION);
    const current = REQUIRED_RUNTIME_ASSET_DESCRIPTORS.filter(asset => asset.cacheKey === 'wasmAssets')
      .map(asset => new Request(`https://example.com/${asset.path}?v=${asset.versionKind === 'app'
        ? import.meta.env.VITE_APP_ASSET_VERSION : import.meta.env.VITE_WASM_ASSET_VERSION}`));
    const stale = current.map(request => new Request(request.url.replace(/\?v=.*/, '?v=old')));
    const remove = vi.fn();
    vi.stubGlobal('caches', {
      keys: async () => Object.values(cacheNames),
      open: async (name: string) => ({
        keys: async () => name === cacheNames.wasmAssets ? [...current, ...stale] : [],
        delete: remove,
      }),
    });
    let work: Promise<void[]> | undefined;
    activate({ waitUntil: pending => { work = pending; } });
    await work;
    expect(remove.mock.calls.map(([request]: [Request]) => request.url)).toEqual(stale.map(request => request.url));
  });

  it('deletes the caches of the retired libheif runtime on activate', async () => {
    const cacheNames = buildRuntimeBundleCacheNames(import.meta.env.VITE_APP_ASSET_VERSION);
    const retired = ['uhdr-libheif-assets-old-version', `uhdr-libheif-assets-${import.meta.env.VITE_APP_ASSET_VERSION}`];
    const deleteCache = vi.fn(async () => true);
    vi.stubGlobal('caches', {
      keys: async () => [...Object.values(cacheNames), ...retired],
      open: async () => ({ keys: async () => [], delete: vi.fn() }),
      delete: deleteCache,
    });
    let work: Promise<void[]> | undefined;
    activate({ waitUntil: pending => { work = pending; } });
    await work;
    expect(deleteCache.mock.calls.map(([name]: [string]) => name)).toEqual(retired);
  });
});
