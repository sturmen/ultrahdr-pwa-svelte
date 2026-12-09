<script lang="ts">
  import { tick } from 'svelte';
  import Icon from './Icon.svelte';
  import type { ItemDisplayState, QueueListItem } from './queue-presentation.ts';

  let {
    items,
    activeId,
    variant,
    onSelect,
    onRemove,
    onAdd,
  }: {
    items: QueueListItem[];
    activeId: number | null;
    variant: 'strip' | 'list';
    onSelect: (queueId: number) => void;
    onRemove: (queueId: number) => void;
    onAdd: () => void;
  } = $props();

  let container: HTMLElement | null = $state(null);

  const MARKS: Partial<Record<ItemDisplayState, string>> = { saved: '✓', failed: '!', cancelled: '!', outdated: '↻' };

  async function focusItem(queueId: number) {
    await tick();
    const button = container?.querySelector<HTMLElement>(`[data-queue-id="${queueId}"]`);
    button?.focus();
    button?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  function handleKeyDown(event: KeyboardEvent, index: number) {
    const last = items.length - 1;
    const targets: Record<string, number> = {
      ArrowLeft: index - 1,
      ArrowUp: index - 1,
      ArrowRight: index + 1,
      ArrowDown: index + 1,
      Home: 0,
      End: last,
    };
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      const neighbour = items[index + 1] ?? items[index - 1];
      onRemove(items[index].queueId);
      if (neighbour) void focusItem(neighbour.queueId);
      return;
    }
    const target = targets[event.key];
    if (target === undefined) return;
    event.preventDefault();
    const next = items[Math.max(0, Math.min(last, target))];
    if (!next) return;
    onSelect(next.queueId);
    void focusItem(next.queueId);
  }

  $effect(() => {
    if (activeId === null || !container) return;
    const button = container.querySelector<HTMLElement>(`[data-queue-id="${activeId}"]`);
    button?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  });
</script>

<div class="queue {variant}" bind:this={container} data-testid="queue-list" role="listbox" aria-label="Images" aria-orientation={variant === 'strip' ? 'horizontal' : 'vertical'}>
  {#each items as item, index (item.queueId)}
    <button
      type="button"
      class="item"
      class:active={item.queueId === activeId}
      role="option"
      aria-selected={item.queueId === activeId}
      aria-label={item.ariaLabel}
      tabindex={item.queueId === activeId || (activeId === null && index === 0) ? 0 : -1}
      data-queue-id={item.queueId}
      data-state={item.state}
      data-testid={`queue-item-${index}`}
      onclick={() => onSelect(item.queueId)}
      onkeydown={(event) => handleKeyDown(event, index)}
    >
      <span class="thumb" aria-hidden="true">
        <img src={item.thumbUrl} alt="" draggable="false" />
        {#if item.badge}<span class="badge-text">{item.badge}</span>{/if}
        {#if MARKS[item.state]}<span class="mark {item.state}">{MARKS[item.state]}</span>{/if}
      </span>
      <span class="text" aria-hidden="true">
        <span class="name">{item.filename}</span>
        <span class="status {item.state}">{item.status}</span>
      </span>
    </button>
  {/each}
  {#if variant === 'strip'}
    <button type="button" class="add-tile" aria-label="Add images" onclick={onAdd}>
      <Icon name="add" />
    </button>
  {/if}
</div>

<style>
  .queue {
    display: flex;
    min-height: 0;
  }

  .queue.strip {
    flex-direction: row;
    gap: 8px;
    padding: 8px 16px 12px;
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
  }

  .queue.list {
    flex-direction: column;
    gap: 4px;
    overflow-y: auto;
  }

  .item {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--text-color);
    text-align: left;
    font-weight: 400;
    flex-shrink: 0;
  }

  .list .item.active {
    background: var(--surface-color);
  }

  .thumb {
    position: relative;
    width: 48px;
    height: 48px;
    border-radius: var(--radius-sm);
    background: var(--surface-raised);
    flex-shrink: 0;
  }

  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: inherit;
    display: block;
  }

  .text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .name {
    font-size: 15px;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .status {
    font-size: 13px;
    color: var(--text-secondary);
  }

  .status.failed,
  .status.cancelled {
    color: var(--error);
  }

  .strip .item {
    padding: 0;
    border-radius: var(--radius-md);
  }

  .strip .thumb {
    width: 72px;
    height: 72px;
    border-radius: var(--radius-md);
    border: 2px solid var(--bg-color);
  }

  .strip .item.active .thumb {
    border-color: var(--primary-color);
  }

  .strip .text {
    display: none;
  }

  .list .badge-text,
  .list .mark {
    display: none;
  }

  .badge-text {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    border-radius: inherit;
    background: rgba(17, 18, 20, 0.45);
    color: var(--text-color);
    font-size: 13px;
    font-weight: 600;
  }

  .mark {
    position: absolute;
    right: -6px;
    top: -6px;
    width: 22px;
    height: 22px;
    border-radius: 11px;
    border: 2px solid var(--bg-color);
    display: grid;
    place-items: center;
    font-size: 13px;
    font-weight: 700;
    color: var(--text-on-primary);
    background: var(--success);
  }

  .mark.failed,
  .mark.cancelled {
    background: var(--error);
  }

  .mark.outdated {
    background: var(--primary-color);
  }

  .add-tile {
    width: 72px;
    height: 72px;
    padding: 0;
    flex-shrink: 0;
    border-radius: var(--radius-md);
    border: 1px dashed var(--border-dashed);
    background: transparent;
    color: var(--text-secondary);
    display: grid;
    place-items: center;
  }
</style>
