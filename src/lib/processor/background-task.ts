type TaskRuntime = {
  scheduler?: {
    postTask?: (task: () => unknown, options: { priority: 'background' }) => Promise<unknown>;
  };
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => unknown;
};

/** Runs work at background priority where the platform offers a scheduler. */
export function queueNonUrgentTask(
  task: () => unknown,
  runtime: TaskRuntime = globalThis as TaskRuntime,
): Promise<unknown> {
  if (typeof runtime?.scheduler?.postTask === 'function') {
    return runtime.scheduler.postTask(task, { priority: 'background' }).catch(() => task());
  }
  if (typeof runtime?.requestIdleCallback === 'function') {
    return new Promise((resolve) => {
      runtime.requestIdleCallback!(
        () => {
          Promise.resolve(task()).finally(() => resolve(undefined));
        },
        { timeout: 500 },
      );
    });
  }
  return Promise.resolve().then(task);
}
