import {
  buildRuntimeBundleCacheNames,
  resolveRuntimeBundleCacheName,
} from './runtime-bundle-asset-map.js';

type BundleState = typeof BUNDLE_STATES[keyof typeof BUNDLE_STATES];
type BundleDiagnostics = Record<string, unknown> | null;
type HashBufferFn = (buffer: ArrayBuffer, runtime?: typeof globalThis) => Promise<string>;
type BundleStatusListener = (event: BundleResult) => void;
type BundleDecision = {
  mode: string;
} & Record<string, unknown>;
type PersistedManifestAsset = {
  id: string;
  url: string;
  cacheName: string;
  sha256: string;
  byteLength?: number | null;
  kind?: string;
};
type PersistedManifest = {
  bundleVersion: string;
  requiredAssets: PersistedManifestAsset[];
};
type BundleRecord = {
  bundleVersion: string | null;
  ready: boolean;
  state: BundleState;
  validatedAtMs: number | null;
  manifestDigest: string | null;
  resolvedExecutionProviderHint: string | null;
  diagnosticsSummary: BundleDiagnostics;
  cachedManifest: PersistedManifest | null;
};
type BundleResult = {
  ready: boolean;
  blocked?: boolean;
  state: BundleState;
  bundleVersion: string | null;
  validatedAtMs: number | null;
  manifestDigest?: string | null;
  diagnostics: BundleDiagnostics;
  swCommand?: Record<string, unknown>;
};
type BundleRuntime = typeof globalThis & {
  localStorage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  navigator?: Navigator & {
    onLine?: boolean;
    serviceWorker?: ServiceWorkerContainer | {
      controller?: { postMessage?: (message: unknown, transfer?: Transferable[]) => void } | null;
      ready?: Promise<ServiceWorkerRegistration | null>;
    };
  };
  caches?: CacheStorage;
  fetch?: typeof fetch;
  crypto?: Crypto;
  performance?: Performance;
};
type BundleOptions = {
  runtime?: BundleRuntime;
  manifest?: PersistedManifest;
  loadManifest?: (options?: { runtime?: BundleRuntime }) => Promise<PersistedManifest>;
  hashBuffer?: HashBufferFn;
};

const OFFLINE_BUNDLE_MANIFEST_PATH = 'models/runtime-bundle-manifest.json';
export const OFFLINE_BUNDLE_STORAGE_KEY = 'ultrahdr:offline-bundle:v1';

export const BUNDLE_STATES = Object.freeze({
  EMPTY: 'EMPTY',
  PREPARING: 'PREPARING',
  READY: 'READY',
  STALE: 'STALE',
  CORRUPT: 'CORRUPT',
  REPAIRING: 'REPAIRING',
  FAILED: 'FAILED',
});

const bundleStatusListeners = new Set<BundleStatusListener>();
let inflightEnsurePromise: Promise<BundleResult> | null = null;
let inflightPreparePromise: Promise<BundleResult> | null = null;
const CACHE_NAMES = buildRuntimeBundleCacheNames(
  typeof import.meta.env.VITE_APP_ASSET_VERSION === 'string'
    ? import.meta.env.VITE_APP_ASSET_VERSION.trim()
    : '',
);

function nowMs(runtime: BundleRuntime = globalThis): number {
  const performanceNow = runtime?.performance?.now;
  if (typeof performanceNow === 'function') {
    return Math.floor(performanceNow.call(runtime?.performance));
  }
  return Date.now();
}

function resolveBaseUrl(): string {
  const baseUrl = import.meta.env.BASE_URL || '/';
  return baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
}

function resolveAssetUrl(assetPath: string): string {
  const normalized = String(assetPath || '').replace(/^\/+/, '');
  return `${resolveBaseUrl()}${normalized}`;
}

function resolveManifestUrl(): string {
  return resolveAssetUrl(OFFLINE_BUNDLE_MANIFEST_PATH);
}

function normalizeBundleState(state: unknown): BundleState {
  if (typeof state !== 'string') {
    return BUNDLE_STATES.EMPTY;
  }
  const normalized = state.trim().toUpperCase();
  if (BUNDLE_STATES[normalized]) {
    return BUNDLE_STATES[normalized];
  }
  return BUNDLE_STATES.EMPTY;
}

function readBundleRecord(runtime: BundleRuntime = globalThis): BundleRecord | null {
  const storage = runtime?.localStorage;
  if (!storage || typeof storage.getItem !== 'function') {
    return null;
  }

  try {
    const raw = storage.getItem(OFFLINE_BUNDLE_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    return {
      bundleVersion: typeof parsed.bundleVersion === 'string' ? parsed.bundleVersion : null,
      ready: parsed.ready === true,
      state: normalizeBundleState(parsed.state),
      validatedAtMs: Number.isFinite(Number(parsed.validatedAtMs))
        ? Math.floor(Number(parsed.validatedAtMs))
        : null,
      manifestDigest: typeof parsed.manifestDigest === 'string' ? parsed.manifestDigest : null,
      resolvedExecutionProviderHint:
        typeof parsed.resolvedExecutionProviderHint === 'string'
          ? parsed.resolvedExecutionProviderHint
          : null,
      diagnosticsSummary:
        parsed.diagnosticsSummary && typeof parsed.diagnosticsSummary === 'object'
          ? { ...parsed.diagnosticsSummary }
          : null,
      cachedManifest:
        parsed.cachedManifest && typeof parsed.cachedManifest === 'object'
          ? validateManifest(parsed.cachedManifest)
          : null,
    };
  } catch {
    return null;
  }
}

function writeBundleRecord(record: BundleRecord, runtime: BundleRuntime = globalThis): void {
  const storage = runtime?.localStorage;
  if (!storage || typeof storage.setItem !== 'function') {
    return;
  }

  try {
    storage.setItem(OFFLINE_BUNDLE_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Best-effort persistence only.
  }
}

function emitBundleStatus(event: BundleResult): void {
  for (const listener of bundleStatusListeners) {
    try {
      listener(event);
    } catch (_error) {
      // Best-effort listener fan-out.
    }
  }
}

export function subscribeBundleStatus(listener: BundleStatusListener | unknown): () => void {
  if (typeof listener !== 'function') {
    return () => {};
  }

  bundleStatusListeners.add(listener);
  return () => {
    bundleStatusListeners.delete(listener);
  };
}

function createManifestDigest(manifest: unknown): string {
  const payload = JSON.stringify(manifest || {});
  let hash = 2166136261;
  for (let index = 0; index < payload.length; index += 1) {
    hash ^= payload.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv32:${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

async function hashBufferDefault(buffer: ArrayBuffer, runtime: BundleRuntime = globalThis): Promise<string> {
  const subtle = runtime?.crypto?.subtle || globalThis?.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== 'function') {
    throw new Error('crypto.subtle.digest is unavailable for bundle hash verification.');
  }

  const digest = await subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

function validateManifest(manifest: unknown): PersistedManifest {
  if (!manifest || typeof manifest !== 'object') {
    throw new Error('Runtime bundle manifest is invalid.');
  }
  if (typeof manifest.bundleVersion !== 'string' || manifest.bundleVersion.trim().length === 0) {
    throw new Error('Runtime bundle manifest bundleVersion is required.');
  }
  if (!Array.isArray(manifest.requiredAssets)) {
    throw new Error('Runtime bundle manifest requiredAssets must be an array.');
  }

  for (const asset of manifest.requiredAssets) {
    if (!asset || typeof asset !== 'object') {
      throw new Error('Runtime bundle manifest asset entries must be objects.');
    }
    if (typeof asset.id !== 'string' || asset.id.trim().length === 0) {
      throw new Error('Runtime bundle manifest asset id is required.');
    }
    if (typeof asset.url !== 'string' || asset.url.trim().length === 0) {
      throw new Error(`Runtime bundle manifest asset url is required for ${asset.id}.`);
    }
    if (typeof asset.cacheName !== 'string' || asset.cacheName.trim().length === 0) {
      throw new Error(`Runtime bundle manifest cacheName is required for ${asset.id}.`);
    }
    if (typeof asset.sha256 !== 'string' || asset.sha256.trim().length !== 64) {
      throw new Error(`Runtime bundle manifest sha256 is required for ${asset.id}.`);
    }
  }

  return manifest;
}

async function loadManifestDefault({ runtime = globalThis }: { runtime?: BundleRuntime } = {}): Promise<PersistedManifest> {
  const fetchFn = runtime?.fetch || globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('fetch is unavailable for runtime bundle manifest loading.');
  }

  const manifestUrl = resolveManifestUrl();
  const response = await fetchFn.call(runtime, manifestUrl, { credentials: 'same-origin' });
  if (!response?.ok) {
    throw new Error(`Failed to fetch runtime bundle manifest: ${response?.status || 'unknown'}.`);
  }

  const manifest = await response.json();
  return validateManifest(manifest);
}

function buildDiagnosticsSummary({
  missingAssets = [],
  mismatchedAssets = [],
  staleVersion = false,
}: {
  missingAssets?: Array<{ id: string }>;
  mismatchedAssets?: Array<{ id: string }>;
  staleVersion?: boolean;
} = {}): Record<string, unknown> {
  return {
    missingAssetCount: missingAssets.length,
    mismatchedAssetCount: mismatchedAssets.length,
    staleVersion,
    missingAssetIds: missingAssets.map((asset) => asset.id),
    mismatchedAssetIds: mismatchedAssets.map((asset) => asset.id),
  };
}

function cloneDiagnosticsObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? { ...value } : null;
}

function summarizeServiceWorkerCommandFailure(error: unknown): Record<string, unknown> | null {
  if (!error || typeof error !== 'object') {
    return null;
  }

  return {
    name: typeof error.name === 'string' ? error.name : 'Error',
    code: typeof error.code === 'string' ? error.code : null,
    message: typeof error.message === 'string' ? error.message : String(error),
    stackSnippet: typeof error.stackSnippet === 'string' ? error.stackSnippet : null,
    diagnostics: cloneDiagnosticsObject(error.diagnostics),
    swCommand: cloneDiagnosticsObject(error.swCommand),
  };
}

function mergeDiagnostics(
  baseDiagnostics: unknown,
  extraDiagnostics: Record<string, unknown> | null = null,
): Record<string, unknown> {
  const base = cloneDiagnosticsObject(baseDiagnostics) || {};
  const extra = cloneDiagnosticsObject(extraDiagnostics);
  return extra ? { ...base, ...extra } : base;
}

function createOfflineBundleDecision(
  mode: string,
  extras: Record<string, unknown> = {},
): BundleDecision {
  return {
    mode,
    ...extras,
  };
}

function createAssetValidationSummary(
  missingAssets: Array<{ id: string }> = [],
  mismatchedAssets: Array<{ id: string }> = [],
  assetChecks: Record<string, unknown>[] = [],
): Record<string, unknown> {
  return {
    missingAssetCount: missingAssets.length,
    mismatchedAssetCount: mismatchedAssets.length,
    missingAssetIds: missingAssets.map((asset) => asset.id),
    mismatchedAssetIds: mismatchedAssets.map((asset) => asset.id),
    assetChecks: Array.isArray(assetChecks) ? assetChecks : [],
  };
}

async function validateAssetsFromManifest({
  runtime = globalThis,
  manifest,
  cacheStorage,
  hashBuffer,
}: {
  runtime?: BundleRuntime;
  manifest: PersistedManifest;
  cacheStorage: CacheStorage;
  hashBuffer: HashBufferFn;
}): Promise<{
  missingAssets: Array<{ id: string; url: string }>;
  mismatchedAssets: Array<{ id: string; url: string; reason: string }>;
  assetChecks: Record<string, unknown>[];
}> {
  const missingAssets = [];
  const mismatchedAssets = [];
  const assetChecks = [];

  for (const requiredAsset of manifest.requiredAssets) {
    const checkStartedAtMs = nowMs(runtime);
    const cacheName = resolveRuntimeBundleCacheName(requiredAsset.url, CACHE_NAMES)
      || requiredAsset.cacheName;
    const cache = await cacheStorage.open(cacheName);
    const assetUrl = resolveAssetUrl(requiredAsset.url);
    const response = await cache.match(assetUrl);
    if (!response) {
      const durationMs = Math.max(0, nowMs(runtime) - checkStartedAtMs);
      missingAssets.push({ id: requiredAsset.id, url: requiredAsset.url });
      assetChecks.push({
        id: requiredAsset.id,
        url: requiredAsset.url,
        durationMs,
        matched: false,
        reason: 'missing',
      });
      continue;
    }

    const bytes = await response.arrayBuffer();
    const actualByteLength = Number.isFinite(Number(bytes?.byteLength)) ? bytes.byteLength : null;

    if (
      Number.isFinite(Number(requiredAsset.byteLength))
      && Number(requiredAsset.byteLength) !== actualByteLength
    ) {
      const durationMs = Math.max(0, nowMs(runtime) - checkStartedAtMs);
      mismatchedAssets.push({
        id: requiredAsset.id,
        url: requiredAsset.url,
        reason: 'byteLength',
      });
      assetChecks.push({
        id: requiredAsset.id,
        url: requiredAsset.url,
        durationMs,
        matched: false,
        reason: 'byteLength',
        expectedByteLength: Number(requiredAsset.byteLength),
        actualByteLength,
      });
      continue;
    }

    const digest = await hashBuffer(bytes, runtime);
    if (digest !== requiredAsset.sha256) {
      const durationMs = Math.max(0, nowMs(runtime) - checkStartedAtMs);
      mismatchedAssets.push({
        id: requiredAsset.id,
        url: requiredAsset.url,
        reason: 'sha256',
      });
      assetChecks.push({
        id: requiredAsset.id,
        url: requiredAsset.url,
        durationMs,
        matched: false,
        reason: 'sha256',
        expectedHash: requiredAsset.sha256,
        actualHash: digest,
      });
      continue;
    }

    const durationMs = Math.max(0, nowMs(runtime) - checkStartedAtMs);
    assetChecks.push({
      id: requiredAsset.id,
      url: requiredAsset.url,
      durationMs,
      matched: true,
      byteLength: actualByteLength,
    });
  }

  return { missingAssets, mismatchedAssets, assetChecks };
}

function resolveRuntimeStartupOnline(runtime: BundleRuntime = globalThis): boolean {
  return runtime?.navigator?.onLine !== false;
}

function isReachabilityError(error: unknown): boolean {
  if (error instanceof TypeError) {
    return true;
  }
  const message = typeof (error as { message?: unknown })?.message === 'string'
    ? String((error as { message: string }).message).toLowerCase()
    : '';
  return message.includes('failed to fetch')
    || message.includes('networkerror')
    || message.includes('load failed')
    || message.includes('network request failed');
}

function createTrustedReadyFallbackResult(
  record: BundleRecord,
  fallbackReason: string,
  extraDiagnostics: Record<string, unknown> | null = null,
): BundleResult {
  return {
    ready: true,
    blocked: false,
    state: record.state || BUNDLE_STATES.READY,
    bundleVersion: record.bundleVersion || null,
    validatedAtMs: record.validatedAtMs || null,
    manifestDigest: record.manifestDigest || null,
    diagnostics: mergeDiagnostics(record.diagnosticsSummary, {
      offlineFallbackUsed: true,
      fallbackReason,
      ...(extraDiagnostics || {}),
      offlineBundleDecision: createOfflineBundleDecision('cached-ready-record', {
        fallbackReason,
      }),
    }),
  };
}

async function resolveReachabilityFallback({
  runtime,
  record,
  hashBuffer,
  manifestError,
}: {
  runtime: BundleRuntime;
  record: BundleRecord | null;
  hashBuffer: HashBufferFn;
  manifestError: unknown;
}): Promise<BundleResult> {
  const manifestFetchError = summarizeServiceWorkerCommandFailure(manifestError) || {
    message: typeof (manifestError as { message?: unknown })?.message === 'string'
      ? String((manifestError as { message: string }).message)
      : String(manifestError),
  };

  if (record?.ready === true && record.cachedManifest) {
    const validationResult = await validateBundle({
      runtime,
      manifest: record.cachedManifest,
      hashBuffer,
    });
    if (validationResult.ready) {
      return {
        ...validationResult,
        blocked: false,
        diagnostics: mergeDiagnostics(validationResult.diagnostics, {
          offlineFallbackUsed: true,
          fallbackReason: 'manifest-fetch-failed-cached-manifest',
          manifestFetchError,
          offlineBundleDecision: createOfflineBundleDecision('cached-manifest-validation', {
            fallbackReason: 'manifest-fetch-failed-cached-manifest',
          }),
        }),
      };
    }
    if (validationResult.state === BUNDLE_STATES.CORRUPT) {
      return {
        ...validationResult,
        blocked: true,
      };
    }
  }

  if (record?.ready === true) {
    return createTrustedReadyFallbackResult(record, 'manifest-fetch-failed-ready-record', {
      manifestFetchError,
    });
  }

  const state = record?.state || BUNDLE_STATES.EMPTY;
  return {
    ready: false,
    blocked: true,
    state,
    bundleVersion: record?.bundleVersion || null,
    validatedAtMs: record?.validatedAtMs || null,
    diagnostics: mergeDiagnostics(record?.diagnosticsSummary, {
      reason: 'offline-without-ready-bundle',
      manifestFetchError,
      offlineBundleDecision: createOfflineBundleDecision('blocked-offline-without-ready-bundle'),
    }),
  };
}

async function invokeServiceWorkerBundleCommand(
  runtime: BundleRuntime,
  type: string,
  timeoutMs = 20_000,
): Promise<Record<string, unknown> | null> {
  const serviceWorkerContainer = runtime?.navigator?.serviceWorker;
  let messageTarget = serviceWorkerContainer?.controller || null;
  let commandSource = 'missing-target';
  const normalizedTimeoutMs = Math.max(1, Math.floor(Number(timeoutMs) || 20_000));

  if (!messageTarget && serviceWorkerContainer?.ready) {
    try {
      // `ready` never settles while a service worker is stuck installing (seen on fresh
      // iOS simulators); give up after the command timeout and use the no-worker path.
      const registration = await Promise.race([
        serviceWorkerContainer.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), normalizedTimeoutMs)),
      ]);
      if (registration?.active && typeof registration.active.postMessage === 'function') {
        messageTarget = registration.active;
        commandSource = 'ready-active';
      }
    } catch {
      messageTarget = null;
      commandSource = 'ready-failed';
    }
  } else if (messageTarget) {
    commandSource = 'controller';
  }

  if (!messageTarget || typeof messageTarget.postMessage !== 'function') {
    return null;
  }
  if (typeof MessageChannel === 'undefined') {
    return null;
  }

  const messageId = `${type}:${Date.now()}:${Math.random().toString(16).slice(2)}`;
  const startedAtMs = nowMs(runtime);
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timeoutId = setTimeout(() => {
      channel.port1.onmessage = null;
      const timeoutError = new Error(
        `Service worker bundle command timed out after ${normalizedTimeoutMs}ms: ${type}`,
      );
      timeoutError.name = 'ServiceWorkerBundleCommandTimeoutError';
      timeoutError.code = 'RUNTIME_INIT_OFFLINE_BUNDLE_COMMAND_TIMEOUT';
      timeoutError.swCommand = {
        type,
        messageId,
        commandSource,
        startedAtMs,
        durationMs: normalizedTimeoutMs,
      };
      reject(timeoutError);
    }, normalizedTimeoutMs);

    channel.port1.onmessage = (event) => {
      clearTimeout(timeoutId);
      const payload = event?.data;
      const endedAtMs = nowMs(runtime);
  const swCommand = {
      type,
      messageId,
      commandSource,
      startedAtMs,
      durationMs: Math.max(0, endedAtMs - startedAtMs),
      responseType: payload?.type || null,
      responseOk: payload?.ok === true,
    };

      if (!payload || payload.messageId !== messageId) {
        resolve(null);
        return;
      }
      if (payload.ok !== true) {
        const commandError = new Error(
          payload?.error?.message || `Service worker bundle command failed: ${type}`,
        );
        commandError.swCommand = swCommand;
        commandError.name = typeof payload?.error?.type === 'string'
          ? String(payload.error.type)
          : 'ServiceWorkerBundleCommandError';
        commandError.code = typeof payload?.error?.code === 'string'
          ? String(payload.error.code)
          : 'RUNTIME_INIT_OFFLINE_BUNDLE_COMMAND_FAILED';
        commandError.diagnostics = {
          ...(
            payload?.error?.diagnostics && typeof payload.error.diagnostics === 'object'
              ? payload.error.diagnostics
              : {}
          ),
          swCommand,
          commandErrorMessage: payload?.error?.message || null,
        };
        commandError.stackSnippet = typeof payload?.error?.stackSnippet === 'string'
          ? payload.error.stackSnippet
          : null;
        reject(commandError);
        return;
      }
      const result = typeof payload.result === 'object' && payload.result !== null
        ? { ...payload.result }
        : payload.result;
      if (result && typeof result === 'object') {
        result.swCommand = swCommand;
        const existingDiagnostics = result.diagnostics && typeof result.diagnostics === 'object'
          ? result.diagnostics
          : {};
        result.diagnostics = {
          ...existingDiagnostics,
          swCommand,
        };
      }
      resolve(result || null);
    };

    messageTarget.postMessage({ type, messageId }, [channel.port2]);
  });
}

export function decideRuntimeStartup({
  online,
  bundleState,
}: {
  online: boolean;
  bundleState: unknown;
}): {
  startupMode: string;
  allowRuntimeInit: boolean;
  blockReason: string | null;
  repairAction: string;
} {
  const normalizedState = normalizeBundleState(bundleState);
  if (normalizedState === BUNDLE_STATES.READY) {
    return {
      startupMode: 'ready',
      allowRuntimeInit: true,
      blockReason: null,
      repairAction: 'none',
    };
  }

  if (!online) {
    return {
      startupMode: 'blocked',
      allowRuntimeInit: false,
      blockReason: 'offline-bundle-not-ready',
      repairAction: 'required-before-start',
    };
  }

  return {
    startupMode: 'repairing',
    allowRuntimeInit: false,
    blockReason: null,
    repairAction: 'required-before-start',
  };
}

export function getBundleStatus(runtime: BundleRuntime = globalThis): BundleResult & {
  resolvedExecutionProviderHint?: string | null;
} {
  const record = readBundleRecord(runtime);
  if (!record) {
    return {
      ready: false,
      state: BUNDLE_STATES.EMPTY,
      bundleVersion: null,
      validatedAtMs: null,
      diagnostics: null,
    };
  }

  return {
    ready: record.ready === true,
    state: normalizeBundleState(record.state),
    bundleVersion: record.bundleVersion || null,
    validatedAtMs: record.validatedAtMs || null,
    resolvedExecutionProviderHint: record.resolvedExecutionProviderHint || null,
    diagnostics: record.diagnosticsSummary || null,
  };
}

export async function getBundleManifestSummary({
  runtime = globalThis,
  manifest,
  loadManifest = loadManifestDefault,
}: BundleOptions = {}): Promise<{
  bundleVersion: string;
  assetCount: number;
  totalBytes: number;
}> {
  const resolvedManifest = validateManifest(
    manifest || (await loadManifest({ runtime })),
  );
  const totalBytes = resolvedManifest.requiredAssets.reduce((sum, asset) => {
    const byteLength = Number(asset?.byteLength);
    if (!Number.isFinite(byteLength) || byteLength < 0) {
      return sum;
    }
    return sum + byteLength;
  }, 0);

  return {
    bundleVersion: resolvedManifest.bundleVersion,
    assetCount: resolvedManifest.requiredAssets.length,
    totalBytes,
  };
}

export async function validateBundle({
  runtime = globalThis,
  manifest,
  loadManifest = loadManifestDefault,
  hashBuffer = hashBufferDefault,
}: BundleOptions = {}): Promise<BundleResult> {
  let serviceWorkerValidationError = null;
  try {
    const swResult = await invokeServiceWorkerBundleCommand(runtime, 'UHDR_VALIDATE_BUNDLE');
    if (swResult && typeof swResult === 'object' && typeof swResult.state === 'string') {
      const existingRecord = readBundleRecord(runtime);
      writeBundleRecord({
        bundleVersion: swResult.bundleVersion || existingRecord?.bundleVersion || null,
        ready: swResult.ready === true,
        state: normalizeBundleState(swResult.state),
        validatedAtMs: Number.isFinite(Number(swResult.validatedAtMs))
          ? Math.floor(Number(swResult.validatedAtMs))
          : Date.now(),
        manifestDigest: swResult.manifestDigest || existingRecord?.manifestDigest || null,
        resolvedExecutionProviderHint: existingRecord?.resolvedExecutionProviderHint || null,
        diagnosticsSummary: swResult.diagnostics || null,
        cachedManifest: existingRecord?.cachedManifest || null,
      }, runtime);
      emitBundleStatus(swResult);
      return swResult;
    }
  } catch (error) {
    serviceWorkerValidationError = summarizeServiceWorkerCommandFailure(error);
    // Fall through to local validation path.
  }

  const resolvedManifest = validateManifest(
    manifest || (await loadManifest({ runtime })),
  );

  const cacheStorage = runtime?.caches || globalThis.caches;
  if (!cacheStorage || typeof cacheStorage.open !== 'function') {
    const diagnostics = mergeDiagnostics(
      buildDiagnosticsSummary({ staleVersion: false }),
      serviceWorkerValidationError
        ? { serviceWorkerValidationError }
        : null,
    );
    const result = {
      ready: false,
      state: BUNDLE_STATES.FAILED,
      blocked: resolveRuntimeStartupOnline(runtime) === false,
      bundleVersion: resolvedManifest.bundleVersion,
      validatedAtMs: Date.now(),
      manifestDigest: createManifestDigest(resolvedManifest),
      diagnostics,
    };
    writeBundleRecord({
      bundleVersion: result.bundleVersion,
      ready: result.ready,
      state: result.state,
      validatedAtMs: result.validatedAtMs,
      manifestDigest: result.manifestDigest,
      resolvedExecutionProviderHint: null,
      diagnosticsSummary: diagnostics,
      cachedManifest: resolvedManifest,
    }, runtime);
    emitBundleStatus(result);
    return result;
  }

  const { missingAssets, mismatchedAssets, assetChecks } = await validateAssetsFromManifest({
    runtime,
    manifest: resolvedManifest,
    cacheStorage,
    hashBuffer,
  });

  const staleVersion = Boolean(
    readBundleRecord(runtime)?.bundleVersion
    && readBundleRecord(runtime)?.bundleVersion !== resolvedManifest.bundleVersion,
  );

  const diagnosticsWithChecks = createAssetValidationSummary(
    missingAssets,
    mismatchedAssets,
    assetChecks,
  );
  diagnosticsWithChecks.staleVersion = staleVersion;
  if (serviceWorkerValidationError) {
    diagnosticsWithChecks.serviceWorkerValidationError = serviceWorkerValidationError;
  }

  const ready = missingAssets.length === 0 && mismatchedAssets.length === 0;
  let state = BUNDLE_STATES.READY;
  if (!ready && mismatchedAssets.length > 0) {
    state = BUNDLE_STATES.CORRUPT;
  } else if (!ready && staleVersion) {
    state = BUNDLE_STATES.STALE;
  } else if (!ready) {
    state = BUNDLE_STATES.EMPTY;
  }

  const result = {
    ready,
    state,
    blocked: !ready && resolveRuntimeStartupOnline(runtime) === false,
    bundleVersion: resolvedManifest.bundleVersion,
    validatedAtMs: Date.now(),
    manifestDigest: createManifestDigest(resolvedManifest),
    diagnostics: diagnosticsWithChecks,
  };

  const existingRecord = readBundleRecord(runtime);
  writeBundleRecord({
    bundleVersion: result.bundleVersion,
    ready: result.ready,
    state: result.state,
    validatedAtMs: result.validatedAtMs,
    manifestDigest: result.manifestDigest,
    resolvedExecutionProviderHint: existingRecord?.resolvedExecutionProviderHint || null,
    diagnosticsSummary: diagnosticsWithChecks,
    cachedManifest: resolvedManifest,
  }, runtime);

  emitBundleStatus(result);
  return result;
}

async function prepareBundleInternal({
  runtime = globalThis,
  force = false,
  manifest,
  loadManifest = loadManifestDefault,
  hashBuffer = hashBufferDefault,
  stateOverride = BUNDLE_STATES.PREPARING,
  diagnosticsAugmentations = null,
}: BundleOptions & {
  force?: boolean;
  stateOverride?: BundleState;
  diagnosticsAugmentations?: Record<string, unknown> | null;
} = {}): Promise<BundleResult> {
  const resolvedManifest = validateManifest(
    manifest || (await loadManifest({ runtime })),
  );

  const currentRecord = readBundleRecord(runtime);
  if (
    !force
    && currentRecord?.ready === true
    && currentRecord?.bundleVersion === resolvedManifest.bundleVersion
  ) {
    return validateBundle({ runtime, manifest: resolvedManifest, hashBuffer });
  }

  writeBundleRecord({
    bundleVersion: resolvedManifest.bundleVersion,
    ready: false,
    state: stateOverride,
    validatedAtMs: Date.now(),
    manifestDigest: createManifestDigest(resolvedManifest),
    resolvedExecutionProviderHint: currentRecord?.resolvedExecutionProviderHint || null,
    diagnosticsSummary: null,
    cachedManifest: resolvedManifest,
  }, runtime);

  const fetchFn = runtime?.fetch || globalThis.fetch;
  const cacheStorage = runtime?.caches || globalThis.caches;
  if (typeof fetchFn !== 'function' || !cacheStorage || typeof cacheStorage.open !== 'function') {
    const diagnostics = mergeDiagnostics(
      buildDiagnosticsSummary({ staleVersion: false }),
      diagnosticsAugmentations,
    );
    const failedResult = {
      ready: false,
      state: BUNDLE_STATES.FAILED,
      blocked: resolveRuntimeStartupOnline(runtime) === false,
      bundleVersion: resolvedManifest.bundleVersion,
      validatedAtMs: Date.now(),
      manifestDigest: createManifestDigest(resolvedManifest),
      diagnostics,
    };
    writeBundleRecord({
      bundleVersion: failedResult.bundleVersion,
      ready: false,
      state: failedResult.state,
      validatedAtMs: failedResult.validatedAtMs,
      manifestDigest: failedResult.manifestDigest,
      resolvedExecutionProviderHint: currentRecord?.resolvedExecutionProviderHint || null,
      diagnosticsSummary: diagnostics,
      cachedManifest: resolvedManifest,
    }, runtime);
    emitBundleStatus(failedResult);
    return failedResult;
  }

  const fetchAttempts = [];

  for (const requiredAsset of resolvedManifest.requiredAssets) {
    const fetchStartedAtMs = nowMs(runtime);
    const assetUrl = resolveAssetUrl(requiredAsset.url);
    const response = await fetchFn.call(runtime, assetUrl, { credentials: 'same-origin' });
    const requestDurationMs = Math.max(0, nowMs(runtime) - fetchStartedAtMs);
    const contentLength = Number(response?.headers?.get?.('content-length'));
    const responseSummary = {
      id: requiredAsset.id,
      url: requiredAsset.url,
      requestedUrl: assetUrl,
      status: response?.status || null,
      statusText: response?.statusText || null,
      requestDurationMs,
      contentLength: Number.isFinite(contentLength) ? contentLength : null,
      success: response?.ok === true,
    };
    fetchAttempts.push(responseSummary);

    if (!response?.ok) {
      const diagnostics = mergeDiagnostics({
        ...buildDiagnosticsSummary({ staleVersion: false }),
        failedAssetId: requiredAsset.id,
        failedAssetUrl: requiredAsset.url,
        failedAssetStatus: response?.status || null,
        fetchAttempts,
      }, diagnosticsAugmentations);
      const failedResult = {
        ready: false,
        state: BUNDLE_STATES.FAILED,
        blocked: resolveRuntimeStartupOnline(runtime) === false,
        bundleVersion: resolvedManifest.bundleVersion,
        validatedAtMs: Date.now(),
        manifestDigest: createManifestDigest(resolvedManifest),
        diagnostics,
      };
      writeBundleRecord({
        bundleVersion: failedResult.bundleVersion,
        ready: false,
        state: failedResult.state,
        validatedAtMs: failedResult.validatedAtMs,
        manifestDigest: failedResult.manifestDigest,
        resolvedExecutionProviderHint: currentRecord?.resolvedExecutionProviderHint || null,
        diagnosticsSummary: diagnostics,
        cachedManifest: resolvedManifest,
      }, runtime);
      emitBundleStatus(failedResult);
      return failedResult;
    }

    const responseBody = await response.arrayBuffer();
    responseSummary.byteLength = responseBody.byteLength;

    const cacheName = resolveRuntimeBundleCacheName(requiredAsset.url, CACHE_NAMES) || requiredAsset.cacheName;
    const cache = await cacheStorage.open(cacheName);
    await cache.put(
      assetUrl,
      new Response(responseBody, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      }),
    );
  }

  const prepared = await validateBundle({
    runtime,
    manifest: resolvedManifest,
    hashBuffer,
  });

  if (prepared && typeof prepared === 'object') {
    prepared.diagnostics = mergeDiagnostics({
      ...prepared.diagnostics,
      fetchAttempts,
    }, diagnosticsAugmentations);
  }

  return prepared;
}

export async function prepareBundle(options: BundleOptions = {}): Promise<BundleResult> {
  if (inflightPreparePromise) {
    return inflightPreparePromise;
  }

  inflightPreparePromise = (async () => {
    try {
      const swResult = await invokeServiceWorkerBundleCommand(
        options?.runtime || globalThis,
        'UHDR_PREPARE_BUNDLE',
      );
      if (swResult && typeof swResult === 'object' && typeof swResult.state === 'string') {
        const runtime = options?.runtime || globalThis;
        const existingRecord = readBundleRecord(runtime);
        writeBundleRecord({
          bundleVersion: swResult.bundleVersion || existingRecord?.bundleVersion || null,
          ready: swResult.ready === true,
          state: normalizeBundleState(swResult.state),
          validatedAtMs: Number.isFinite(Number(swResult.validatedAtMs))
            ? Math.floor(Number(swResult.validatedAtMs))
            : Date.now(),
          manifestDigest: swResult.manifestDigest || existingRecord?.manifestDigest || null,
          resolvedExecutionProviderHint: existingRecord?.resolvedExecutionProviderHint || null,
          diagnosticsSummary: swResult.diagnostics || null,
          cachedManifest: existingRecord?.cachedManifest || null,
        }, runtime);
        emitBundleStatus(swResult);
        return swResult;
      }
    } catch (error) {
      const serviceWorkerPrepareError = summarizeServiceWorkerCommandFailure(error);
      return prepareBundleInternal({
        ...options,
        diagnosticsAugmentations: serviceWorkerPrepareError
          ? { serviceWorkerPrepareError }
          : null,
      });
      // Fall through to local preparation path.
    }

    return prepareBundleInternal(options);
  })().finally(() => {
    inflightPreparePromise = null;
  });
  return inflightPreparePromise;
}

export async function repairBundle(options: BundleOptions = {}): Promise<BundleResult> {
  try {
    const runtime = options?.runtime || globalThis;
    const swResult = await invokeServiceWorkerBundleCommand(runtime, 'UHDR_REPAIR_BUNDLE');
    if (swResult && typeof swResult === 'object' && typeof swResult.state === 'string') {
      const existingRecord = readBundleRecord(runtime);
      writeBundleRecord({
        bundleVersion: swResult.bundleVersion || existingRecord?.bundleVersion || null,
        ready: swResult.ready === true,
        state: normalizeBundleState(swResult.state),
        validatedAtMs: Number.isFinite(Number(swResult.validatedAtMs))
          ? Math.floor(Number(swResult.validatedAtMs))
          : Date.now(),
        manifestDigest: swResult.manifestDigest || existingRecord?.manifestDigest || null,
        resolvedExecutionProviderHint: existingRecord?.resolvedExecutionProviderHint || null,
        diagnosticsSummary: swResult.diagnostics || null,
        cachedManifest: existingRecord?.cachedManifest || null,
      }, runtime);
      emitBundleStatus(swResult);
      return swResult;
    }
  } catch (error) {
    const serviceWorkerRepairError = summarizeServiceWorkerCommandFailure(error);
    return prepareBundleInternal({
      ...options,
      force: true,
      stateOverride: BUNDLE_STATES.REPAIRING,
      diagnosticsAugmentations: serviceWorkerRepairError
        ? { serviceWorkerRepairError }
        : null,
    });
    // Fall through to local repair path.
  }

  return prepareBundleInternal({
    ...options,
    force: true,
    stateOverride: BUNDLE_STATES.REPAIRING,
  });
}

export async function ensureBundleReady({
  runtime = globalThis,
  loadManifest = loadManifestDefault,
  hashBuffer = hashBufferDefault,
}: BundleOptions = {}): Promise<BundleResult> {
  if (inflightEnsurePromise) {
    return inflightEnsurePromise;
  }

  inflightEnsurePromise = (async () => {
    const online = resolveRuntimeStartupOnline(runtime);
    const cacheStorage = runtime?.caches || globalThis.caches;
    const record = readBundleRecord(runtime);
    if (!cacheStorage || typeof cacheStorage.open !== 'function') {
      const unsupportedResult = {
        ready: online,
        blocked: !online,
        state: BUNDLE_STATES.FAILED,
        bundleVersion: null,
        validatedAtMs: null,
        diagnostics: {
          reason: 'cache-storage-unavailable',
          offlineBundleDecision: createOfflineBundleDecision('cache-storage-unavailable'),
        },
      };
      emitBundleStatus(unsupportedResult);
      return unsupportedResult;
    }

    if (!online) {
      if (record?.ready === true) {
        let serviceWorkerValidationError = null;
        try {
          const swValidation = await invokeServiceWorkerBundleCommand(runtime, 'UHDR_VALIDATE_BUNDLE');
          if (swValidation?.ready === true && typeof swValidation === 'object') {
            return {
              ...swValidation,
              blocked: swValidation.ready !== true,
              diagnostics: mergeDiagnostics(swValidation.diagnostics, {
                offlineBundleDecision: createOfflineBundleDecision('service-worker-validated', {
                  ready: true,
                  state: swValidation.state || null,
                }),
              }),
            };
          }
          const readyResult = {
            ready: true,
            blocked: false,
            state: record.state || BUNDLE_STATES.READY,
            bundleVersion: record.bundleVersion || null,
            validatedAtMs: record.validatedAtMs || null,
            diagnostics: mergeDiagnostics(record.diagnosticsSummary, {
              offlineFallbackUsed: true,
              fallbackReason: 'service-worker-validation-not-ready',
              serviceWorkerValidation: {
                ready: swValidation?.ready === true,
                state: typeof swValidation?.state === 'string' ? swValidation.state : null,
                bundleVersion: swValidation?.bundleVersion || null,
                validatedAtMs: swValidation?.validatedAtMs || null,
                diagnostics: cloneDiagnosticsObject(swValidation?.diagnostics),
                swCommand: cloneDiagnosticsObject(swValidation?.swCommand),
              },
              offlineBundleDecision: createOfflineBundleDecision('cached-ready-record', {
                fallbackReason: 'service-worker-validation-not-ready',
              }),
            }),
          };
          emitBundleStatus(readyResult);
          return readyResult;
        } catch (error) {
          serviceWorkerValidationError = summarizeServiceWorkerCommandFailure(error);
          // Fall back to the last known readiness record when offline.
        }

        const readyResult = {
          ready: true,
          blocked: false,
          state: record.state || BUNDLE_STATES.READY,
          bundleVersion: record.bundleVersion || null,
          validatedAtMs: record.validatedAtMs || null,
          diagnostics: mergeDiagnostics(record.diagnosticsSummary, {
            offlineFallbackUsed: true,
            fallbackReason: 'service-worker-validation-error',
            ...(serviceWorkerValidationError
              ? { serviceWorkerValidationError }
              : {}),
            offlineBundleDecision: createOfflineBundleDecision('cached-ready-record', {
              fallbackReason: 'service-worker-validation-error',
            }),
          }),
        };
        emitBundleStatus(readyResult);
        return readyResult;
      }

      const state = record?.state || BUNDLE_STATES.EMPTY;
      const blockedResult = {
        ready: false,
        blocked: true,
        state,
        bundleVersion: record?.bundleVersion || null,
        validatedAtMs: record?.validatedAtMs || null,
        diagnostics: record?.diagnosticsSummary || {
          reason: 'offline-without-ready-bundle',
          offlineBundleDecision: createOfflineBundleDecision('blocked-offline-without-ready-bundle'),
        },
      };
      emitBundleStatus(blockedResult);
      return blockedResult;
    }

    try {
      const manifest = await loadManifest({ runtime });

      if (record?.ready === true && record.bundleVersion === manifest.bundleVersion) {
        const validationResult = await validateBundle({ runtime, manifest, hashBuffer });
        if (validationResult.ready) {
          return {
            ...validationResult,
            blocked: false,
          };
        }
      }

      const prepared = await prepareBundle({ runtime, manifest, loadManifest, hashBuffer });
      if (prepared.ready) {
        return {
          ...prepared,
          blocked: false,
        };
      }

      const repaired = await repairBundle({ runtime, manifest, loadManifest, hashBuffer });
      return {
        ...repaired,
        blocked: false,
      };
    } catch (error) {
      if (!isReachabilityError(error)) {
        throw error;
      }
      return resolveReachabilityFallback({
        runtime,
        record,
        hashBuffer,
        manifestError: error,
      });
    }
  })().finally(() => {
    inflightEnsurePromise = null;
  });

  return inflightEnsurePromise;
}

export async function setBundleProviderHint(
  provider: string,
  runtime: BundleRuntime = globalThis,
): Promise<void> {
  if (typeof provider !== 'string' || provider.trim().length === 0) {
    return;
  }

  const current = readBundleRecord(runtime);
  if (!current || current.ready !== true) {
    return;
  }

  writeBundleRecord({
    ...current,
    resolvedExecutionProviderHint: provider.trim().toLowerCase(),
  }, runtime);
}
