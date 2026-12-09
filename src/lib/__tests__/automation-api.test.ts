import { afterEach, describe, expect, it, vi } from 'vitest';
import { installAutomationApi, isUnderTestMode, normalizeAutomationFiles } from '../processor/automation-api.ts';

type AutomationWindow = Window & { __ULTRAHDR_AUTOMATION__?: unknown; __ULTRAHDR_UNDER_TEST__?: boolean };

describe('automation api', () => {
  afterEach(() => {
    delete (window as AutomationWindow).__ULTRAHDR_UNDER_TEST__;
    window.history.replaceState(null, '', '/');
  });

  it('detects under-test mode from the flag or the query string', () => {
    expect(isUnderTestMode(globalThis)).toBe(false);
    window.history.replaceState(null, '', '/?under-test=1');
    expect(isUnderTestMode(globalThis)).toBe(true);
    window.history.replaceState(null, '', '/');
    (window as AutomationWindow).__ULTRAHDR_UNDER_TEST__ = true;
    expect(isUnderTestMode(globalThis)).toBe(true);
  });

  it('keeps only File objects', () => {
    const file = new File(['a'], 'a.jpg');
    expect(normalizeAutomationFiles([file, 'x' as unknown as File])).toEqual([file]);
    expect(normalizeAutomationFiles(null)).toEqual([]);
  });

  it('installs only in under-test mode and removes its own handlers on dispose', () => {
    const handlers = { enqueueFiles: vi.fn(), resetState: vi.fn() };
    installAutomationApi(handlers)();
    expect((window as AutomationWindow).__ULTRAHDR_AUTOMATION__).toBeUndefined();

    (window as AutomationWindow).__ULTRAHDR_UNDER_TEST__ = true;
    const dispose = installAutomationApi(handlers);
    expect((window as AutomationWindow).__ULTRAHDR_AUTOMATION__).toEqual(handlers);
    dispose();
    expect((window as AutomationWindow).__ULTRAHDR_AUTOMATION__).toBeUndefined();
  });
});
