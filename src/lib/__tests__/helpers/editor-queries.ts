import { screen } from '@testing-library/svelte';

const FINISHED = ['ready', 'saved', 'outdated'];

/** Queue rows/thumbnails in display order. */
export function queueItems(): HTMLElement[] {
  return screen.queryAllByTestId(/^queue-item-\d+$/);
}

/** Items that have an output (the old "Results" count). */
export function finishedItemCount(): number {
  return queueItems().filter((item) => FINISHED.includes(item.dataset.state ?? '')).length;
}

export function itemState(index: number): string | undefined {
  return screen.getByTestId(`queue-item-${index}`).dataset.state;
}
