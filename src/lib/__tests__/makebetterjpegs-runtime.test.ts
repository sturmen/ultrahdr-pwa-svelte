import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const wasm = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
const factory = 'let wasm_bindgen = { initSync() { return { memory: new WebAssembly.Memory({initial: 1}) }; } };';

describe('makebetterjpegs runtime lifetime and offline contract', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    vi.stubGlobal('__ultrahdrDiagnosticsRecorder', undefined);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('shares loaded code, uses separate disposable heaps, and records their release', async () => {
    const fetch = vi.fn(async (url: string) => new Response(url.includes('.wasm') ? wasm : factory));
    vi.stubGlobal('fetch', fetch);
    const { withMakeBetterJpegs } = await import('../makebetterjpegs-runtime.ts');
    const memories: WebAssembly.Memory[] = [];
    await Promise.all([1, 2].map(() => withMakeBetterJpegs('test', (_engine, memory) => {
      memories.push(memory);
      return 1;
    })));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(memories[0]).not.toBe(memories[1]);
    const { getRecordedDiagnosticsEvents: events } = await import('../diagnostics-events.ts');
    expect(events().filter(event => event.name === 'makebetterjpegs-instance-released')).toHaveLength(2);
    expect(events()).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'makebetterjpegs-operation-completed', context: expect.objectContaining({ memoryBytes: 65536 }) }),
    ]));
  });

  it('loads both bindings and wasm from Cache Storage offline', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    vi.stubGlobal('caches', { match: vi.fn(async (url: string) => new Response(url.includes('.wasm') ? wasm : factory)) });
    const { withMakeBetterJpegs } = await import('../makebetterjpegs-runtime.ts');
    await expect(withMakeBetterJpegs('test', () => 'ready')).resolves.toBe('ready');
    const { getRecordedDiagnosticsEvents: events } = await import('../diagnostics-events.ts');
    expect(events().filter(event => event.name === 'makebetterjpegs-asset-fetched')).toEqual([
      expect.objectContaining({ context: expect.objectContaining({ cacheSource: 'cache' }) }),
      expect.objectContaining({ context: expect.objectContaining({ cacheSource: 'cache' }) }),
    ]);
  });

  it('reports operation failure and releases its heap without poisoning the next call', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(url.includes('.wasm') ? wasm : factory)));
    const { withMakeBetterJpegs } = await import('../makebetterjpegs-runtime.ts');
    await expect(withMakeBetterJpegs('decode', () => { throw new Error('bad input'); })).rejects.toThrow('bad input');
    await expect(withMakeBetterJpegs('decode', () => 'ok')).resolves.toBe('ok');
    const { getRecordedDiagnosticsEvents: events } = await import('../diagnostics-events.ts');
    expect(events()).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'makebetterjpegs-operation-failed', severity: 'error' }),
      expect.objectContaining({ name: 'makebetterjpegs-instance-released' }),
    ]));
  });

  it('retries after a failed load and includes the engine in the offline bundle', async () => {
    const fetch = vi.fn(async (url: string) => new Response(url.includes('.wasm') ? wasm : factory));
    fetch.mockRejectedValueOnce(new Error('unavailable'));
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', undefined);
    const { withMakeBetterJpegs } = await import('../makebetterjpegs-runtime.ts');
    await expect(withMakeBetterJpegs('test', () => 0)).rejects.toThrow('unavailable');
    await expect(withMakeBetterJpegs('test', () => 1)).resolves.toBe(1);
    const { REQUIRED_RUNTIME_ASSET_DESCRIPTORS } = await import('../runtime-asset-definitions.ts');
    expect(REQUIRED_RUNTIME_ASSET_DESCRIPTORS.filter(asset => asset.id.startsWith('makebetterjpegs')))
      .toHaveLength(2);
    const { getRecordedDiagnosticsEvents: events } = await import('../diagnostics-events.ts');
    expect(events()).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'makebetterjpegs-load-failed', severity: 'error' }),
    ]));
  });

  it('keeps the instance alive until asynchronous codec work settles', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(url.includes('.wasm') ? wasm : factory)));
    const { withMakeBetterJpegs } = await import('../makebetterjpegs-runtime.ts');
    const { getRecordedDiagnosticsEvents: events } = await import('../diagnostics-events.ts');
    const task = withMakeBetterJpegs('encode', async () => {
      await Promise.resolve();
      expect(events().some(event => event.name === 'makebetterjpegs-instance-released')).toBe(false);
      throw new Error('late failure');
    });
    await expect(task).rejects.toThrow('late failure');
    expect(events()).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'makebetterjpegs-operation-failed' }),
      expect.objectContaining({ name: 'makebetterjpegs-instance-released' }),
    ]));
  });
});
