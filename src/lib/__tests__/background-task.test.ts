import { describe, expect, it, vi } from 'vitest';
import { queueNonUrgentTask } from '../processor/background-task.ts';

describe('queueNonUrgentTask', () => {
  it('prefers scheduler.postTask with background priority', async () => {
    const postTask = vi.fn(async (task: () => unknown) => task());
    const task = vi.fn();
    await queueNonUrgentTask(task, { scheduler: { postTask } });
    expect(postTask).toHaveBeenCalledWith(task, { priority: 'background' });
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('falls back to requestIdleCallback and then a microtask', async () => {
    const requestIdleCallback = vi.fn((callback: () => void) => callback());
    const idleTask = vi.fn();
    await queueNonUrgentTask(idleTask, { requestIdleCallback });
    expect(requestIdleCallback).toHaveBeenCalled();
    expect(idleTask).toHaveBeenCalledTimes(1);

    const plainTask = vi.fn();
    await queueNonUrgentTask(plainTask, {});
    expect(plainTask).toHaveBeenCalledTimes(1);
  });

  it('runs the task directly when postTask rejects', async () => {
    const task = vi.fn();
    await queueNonUrgentTask(task, { scheduler: { postTask: async () => Promise.reject(new Error('x')) } });
    expect(task).toHaveBeenCalledTimes(1);
  });
});
