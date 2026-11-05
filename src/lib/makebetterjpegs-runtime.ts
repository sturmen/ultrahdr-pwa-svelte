import type * as Bindings from '@makebetterjpegs/engine';
import { MAKEBETTERJPEGS_SCRIPT_ASSET, MAKEBETTERJPEGS_WASM_ASSET } from './runtime-asset-definitions.ts';
import { fetchRuntimeAssetBuffer, fetchRuntimeAssetText } from './runtime-assets.ts';
import { recordRuntimeAssetDiagnostics, type RuntimeAssetDiagnosticsEvent } from './diagnostics-events.ts';

type Engine = typeof Bindings;
type EngineEvent = Extract<RuntimeAssetDiagnosticsEvent, { type: 'makebetterjpegs-runtime' }>;
let prepared: Promise<{ createBindings: () => Engine; module: WebAssembly.Module }> | null = null;

function record(phase: EngineEvent['phase'], context: Partial<EngineEvent> = {}): void {
  recordRuntimeAssetDiagnostics(globalThis, {
    type: 'makebetterjpegs-runtime', phase,
    trigger: 'codec', assetId: MAKEBETTERJPEGS_WASM_ASSET.id, versionKind: 'app',
    cacheName: MAKEBETTERJPEGS_WASM_ASSET.bundleCacheName, cacheSource: null,
    byteLength: null, errorCategory: null, ...context,
  });
}

export async function ensureMakeBetterJpegsLoaded(): Promise<void> {
  await prepare();
}

export function resetMakeBetterJpegsRuntime(): void {
  prepared = null;
}

function prepare(): NonNullable<typeof prepared> {
  if (!prepared) {
    record('load-started');
    prepared = (async () => {
      const script = await fetchRuntimeAssetText(MAKEBETTERJPEGS_SCRIPT_ASSET);
      record('asset-fetched', { assetId: MAKEBETTERJPEGS_SCRIPT_ASSET.id, cacheSource: script.cacheSource });
      const binary = await fetchRuntimeAssetBuffer(MAKEBETTERJPEGS_WASM_ASSET);
      record('asset-fetched', { cacheSource: binary.cacheSource, byteLength: binary.asset.byteLength });
      // A fresh closure per operation lets its entire grown WASM heap be
      // collected. ES-module imports would retain that heap in the module cache.
      const createBindings = new Function(`${script.asset}\nreturn wasm_bindgen;`) as () => Engine;
      const module = await WebAssembly.compile(binary.asset);
      record('load-ready');
      return { createBindings, module };
    })().catch((error: unknown) => {
      prepared = null;
      record('load-failed', { errorCategory: 'engine-load', message: String(error) });
      throw error;
    });
  }
  return prepared;
}

export async function withMakeBetterJpegs<T>(
  operation: string,
  run: (engine: Engine, memory: WebAssembly.Memory) => T | Promise<T>,
): Promise<T> {
  const { createBindings, module } = await prepare();
  const engine = createBindings();
  const { memory } = engine.initSync({ module });
  record('operation-started', { operation, memoryBytes: memory.buffer.byteLength });
  try {
    const result = await run(engine, memory);
    record('operation-completed', { operation, memoryBytes: memory.buffer.byteLength });
    return result;
  } catch (error) {
    record('operation-failed', { operation, memoryBytes: memory.buffer.byteLength, message: String(error) });
    throw error;
  } finally {
    record('instance-released', { operation, memoryBytes: memory.buffer.byteLength });
  }
}

export function recordMakeBetterJpegsWarning(operation: string, diagnosticCode: string, message: string): void {
  record('operation-warning', { operation, diagnosticCode, message });
}
