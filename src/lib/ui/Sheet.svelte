<script lang="ts">
  import { onMount, tick, type Snippet } from 'svelte';

  let {
    labelledBy,
    placement,
    testId,
    fitSegment = false,
    onClose,
    children,
  }: {
    labelledBy: string;
    /** full: covers the window; side: panel at the end edge; bottom: panel at the bottom edge. */
    placement: 'full' | 'side' | 'bottom';
    testId?: string;
    /** Keep the panel inside the far viewport segment so it never crosses a hinge. */
    fitSegment?: boolean;
    onClose: () => void;
    children: Snippet;
  } = $props();

  let panel: HTMLDivElement | null = $state(null);

  onMount(() => {
    const previous = document.activeElement as HTMLElement | null;
    void tick().then(() => {
      panel?.querySelector<HTMLElement>('button, [href], input, select, [tabindex]:not([tabindex="-1"])')?.focus();
    });
    return () => previous?.focus?.();
  });

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
    }
  }
</script>

<div class="layer {placement}" class:fit-segment={fitSegment}>
  {#if placement !== 'full'}
    <button type="button" class="backdrop" aria-label="Close" tabindex="-1" onclick={onClose}></button>
  {/if}
  <div
    class="panel"
    role="dialog"
    aria-modal="true"
    aria-labelledby={labelledBy}
    data-testid={testId}
    tabindex="-1"
    bind:this={panel}
    onkeydown={handleKeyDown}
  >
    {@render children()}
  </div>
</div>

<style>
  .layer {
    position: fixed;
    inset: 0;
    z-index: 30;
    display: flex;
  }

  .backdrop {
    position: absolute;
    inset: 0;
    border-radius: 0;
    background: rgba(0, 0, 0, 0.55);
  }

  .panel {
    position: relative;
    display: flex;
    flex-direction: column;
    background: var(--bg-color);
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: calc(12px + env(safe-area-inset-top, 0px)) max(16px, env(safe-area-inset-right, 0px))
      calc(28px + env(safe-area-inset-bottom, 0px)) max(16px, env(safe-area-inset-left, 0px));
  }

  .full .panel {
    width: 100%;
  }

  .side {
    justify-content: flex-end;
  }

  .side .panel {
    width: min(420px, 100%);
    height: 100%;
    border-left: 1px solid var(--border-subtle);
  }

  .bottom {
    align-items: flex-end;
    justify-content: center;
  }

  .bottom .panel {
    width: min(480px, 100%);
    max-height: 80%;
    background: var(--surface-color);
    border-radius: var(--radius-xl) var(--radius-xl) 0 0;
    padding-top: 16px;
  }

  .side.fit-segment .panel {
    width: env(viewport-segment-width 1 0, min(420px, 100%));
  }

  .bottom.fit-segment .panel {
    width: 100%;
    max-height: none;
    height: env(viewport-segment-height 0 1, 50%);
    border-radius: 0;
  }
</style>
