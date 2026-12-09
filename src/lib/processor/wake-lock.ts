type Sentinel = {
  release: () => Promise<void>;
  addEventListener?: (type: 'release', listener: () => void) => void;
};

export interface WakeLockOptions {
  supported: boolean;
  isEnabled: () => boolean;
  onError: (message: string) => void;
}

/** Holds at most one screen wake lock while processing runs. */
export function createWakeLock(options: WakeLockOptions) {
  let sentinel: Sentinel | null = null;

  async function acquire(): Promise<void> {
    if (!options.isEnabled() || !options.supported || sentinel) {
      return;
    }
    const wakeLock = (navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<Sentinel> };
    }).wakeLock;
    if (typeof navigator === 'undefined' || !wakeLock?.request) {
      return;
    }
    try {
      sentinel = await wakeLock.request('screen');
      sentinel.addEventListener?.('release', () => {
        sentinel = null;
      });
    } catch (error) {
      options.onError(
        `Screen wake lock unavailable (${(error as Error)?.message || 'unsupported'}).`,
      );
    }
  }

  async function release(): Promise<void> {
    if (!sentinel) {
      return;
    }
    try {
      await sentinel.release();
    } catch {
      // ignore release errors
    } finally {
      sentinel = null;
    }
  }

  return { acquire, release };
}
