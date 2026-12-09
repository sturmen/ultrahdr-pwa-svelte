import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWakeLock } from '../processor/wake-lock.ts';

function installWakeLock(request: () => Promise<unknown>) {
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
}

describe('wake lock', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'wakeLock');
  });

  it('acquires once and releases the sentinel', async () => {
    const release = vi.fn(async () => {});
    const request = vi.fn(async () => ({ release, addEventListener: vi.fn() }));
    installWakeLock(request);
    const lock = createWakeLock({ supported: true, isEnabled: () => true, onError: vi.fn() });
    await lock.acquire();
    await lock.acquire();
    expect(request).toHaveBeenCalledTimes(1);
    await lock.release();
    expect(release).toHaveBeenCalledTimes(1);
    await lock.release();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('does nothing when disabled or unsupported', async () => {
    const request = vi.fn();
    installWakeLock(request);
    await createWakeLock({ supported: true, isEnabled: () => false, onError: vi.fn() }).acquire();
    await createWakeLock({ supported: false, isEnabled: () => true, onError: vi.fn() }).acquire();
    expect(request).not.toHaveBeenCalled();
  });

  it('reports request failures', async () => {
    installWakeLock(async () => {
      throw new Error('denied');
    });
    const onError = vi.fn();
    await createWakeLock({ supported: true, isEnabled: () => true, onError }).acquire();
    expect(onError).toHaveBeenCalledWith('Screen wake lock unavailable (denied).');
  });
});
