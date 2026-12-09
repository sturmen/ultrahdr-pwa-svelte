import { recordUserDiagnostics } from '../diagnostics-events.ts';

export type AutomationEnqueueFilesOptions = {
  acknowledgeMobileInferenceWarning?: boolean;
};

export type AutomationEnqueueFilesResult = {
  acceptedFileCount: number;
  queued: boolean;
  warningShown: boolean;
};

/** Test seam exposed as `window.__ULTRAHDR_AUTOMATION__` in under-test mode only. */
export type AutomationApi = {
  enqueueFiles: (
    files: File[] | FileList,
    options?: AutomationEnqueueFilesOptions,
  ) => Promise<AutomationEnqueueFilesResult>;
  resetState: () => Promise<{ queueLength: number; resultCount: number }>;
};

type UnderTestRuntime = typeof globalThis & {
  __ULTRAHDR_UNDER_TEST__?: boolean;
  __ULTRAHDR_AUTOMATION__?: AutomationApi;
  location?: Location;
};

export function isUnderTestMode(runtime: typeof globalThis): boolean {
  const candidate = runtime as UnderTestRuntime;
  if (candidate.__ULTRAHDR_UNDER_TEST__ === true) {
    return true;
  }
  const search = typeof candidate.location?.search === 'string' ? candidate.location.search : '';
  const flag = new URLSearchParams(search).get('under-test');
  return flag === '1' || flag === 'true';
}

export function normalizeAutomationFiles(files: File[] | FileList | null | undefined): File[] {
  return Array.from(files || []).filter((file) => file instanceof File);
}

/** Installs the automation API when under test; returns a disposer. */
export function installAutomationApi(api: AutomationApi): () => void {
  if (typeof window === 'undefined' || !isUnderTestMode(globalThis)) {
    return () => {};
  }
  const runtimeWindow = window as unknown as UnderTestRuntime;
  runtimeWindow.__ULTRAHDR_AUTOMATION__ = api;
  recordUserDiagnostics(globalThis, { type: 'automation-api-ready', mode: 'under-test' });
  return () => {
    const installed = runtimeWindow.__ULTRAHDR_AUTOMATION__;
    if (
      installed?.enqueueFiles === api.enqueueFiles &&
      installed?.resetState === api.resetState
    ) {
      delete runtimeWindow.__ULTRAHDR_AUTOMATION__;
    }
  };
}
