import { isIOSLikeRuntime, type RuntimeLike } from './runtime-detection.ts';

// JavaScriptCore frees unreachable WASM memories only when a WASM allocation fails,
// and a processing worker allocates too little JS to collect them otherwise, so heaps
// from earlier codec instances linger and starve the next large decode or encode.
// An impossible 4 GiB request forces that collection and then fails, keeping nothing.
// iOS only (all iOS browsers use JavaScriptCore): desktop budgets could grant it.
export function reclaimUnreachableWasmMemory(
  runtime: RuntimeLike & { WebAssembly?: typeof WebAssembly } = globalThis,
): boolean {
  if (!isIOSLikeRuntime(runtime) || !runtime.WebAssembly) {
    return false;
  }
  try {
    new runtime.WebAssembly.Memory({ initial: 65536 });
  } catch {
    // Expected: the collection ran before the request was refused.
  }
  return true;
}
