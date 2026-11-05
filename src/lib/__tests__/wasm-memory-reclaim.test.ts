import { describe, expect, it, vi } from 'vitest';
import { reclaimUnreachableWasmMemory } from '../wasm-memory-reclaim.ts';

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1';
const SAFARI_MAC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15';
const CHROME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function runtimeWith(userAgent: string, memoryImpl: () => unknown) {
  const Memory = vi.fn(function Memory() { return memoryImpl(); });
  return { runtime: { navigator: { userAgent }, WebAssembly: { Memory } as unknown as typeof WebAssembly }, Memory };
}

describe('reclaimUnreachableWasmMemory', () => {
  it('forces a JavaScriptCore collection with an impossible 4 GiB request', () => {
    const { runtime, Memory } = runtimeWith(IPHONE_UA, () => { throw new RangeError('Out of memory'); });

    expect(reclaimUnreachableWasmMemory(runtime)).toBe(true);
    expect(Memory).toHaveBeenCalledTimes(1);
    expect(Memory).toHaveBeenCalledWith({ initial: 65536 });
  });

  it('does not throw if the request unexpectedly succeeds', () => {
    const { runtime } = runtimeWith(IPHONE_UA, () => ({}));

    expect(reclaimUnreachableWasmMemory(runtime)).toBe(true);
  });

  it('skips desktop Safari, whose larger WASM budget could grant the 4 GiB request', () => {
    const { runtime, Memory } = runtimeWith(SAFARI_MAC_UA, () => ({}));

    expect(reclaimUnreachableWasmMemory(runtime)).toBe(false);
    expect(Memory).not.toHaveBeenCalled();
  });

  it('skips engines that collect WASM memory on their own', () => {
    const { runtime, Memory } = runtimeWith(CHROME_UA, () => ({}));

    expect(reclaimUnreachableWasmMemory(runtime)).toBe(false);
    expect(Memory).not.toHaveBeenCalled();
  });
});
