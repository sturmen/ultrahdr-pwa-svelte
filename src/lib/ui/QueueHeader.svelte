<script lang="ts">
  import Icon from './Icon.svelte';

  let {
    title,
    subtitle = '',
    converting = false,
    progressPercent = 0,
    queueControl = null,
    queueControlDisabled = false,
    showSettings = true,
    compact = false,
    onAdd,
    onSettings,
    onCancel,
    onQueueControl,
  }: {
    title: string;
    subtitle?: string;
    converting?: boolean;
    progressPercent?: number;
    queueControl?: 'Pause' | 'Resume' | null;
    queueControlDisabled?: boolean;
    showSettings?: boolean;
    /** Compact hides Settings while converting, as in the mock. */
    compact?: boolean;
    onAdd: () => void;
    onSettings: () => void;
    onCancel: () => void;
    onQueueControl: () => void;
  } = $props();
</script>

<div class="header" data-testid="queue-header">
  <div class="row">
    <div class="titles">
      <h1 class="title" data-testid="queue-title">{title}</h1>
      {#if subtitle}<span class="subtitle" data-testid="queue-subtitle">{subtitle}</span>{/if}
    </div>
    <div class="buttons">
      {#if queueControl}
        <button
          type="button"
          class:primary={queueControl === 'Resume'}
          data-testid="queue-smart-control"
          disabled={queueControlDisabled}
          onclick={onQueueControl}>{queueControl}</button
        >
      {/if}
      {#if converting}
        <button type="button" data-testid="cancel-current-control" onclick={onCancel}>Cancel</button>
      {:else}
        <button type="button" class="icon" aria-label="Add images" data-testid="header-add" onclick={onAdd}>
          <Icon name="add" />
        </button>
      {/if}
      {#if showSettings && (!converting || !compact)}
        <button type="button" class="icon" aria-label="Settings" data-testid="open-settings" onclick={onSettings}>
          <Icon name="settings" />
        </button>
      {/if}
    </div>
  </div>
  {#if converting}
    <div
      class="progress"
      role="progressbar"
      aria-label="Batch progress"
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow={progressPercent}
      data-testid="batch-progress"
    >
      <span style={`width: ${progressPercent}%`}></span>
    </div>
  {/if}
</div>

<style>
  .header {
    display: flex;
    flex-direction: column;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 56px;
    padding: 6px 0;
  }

  .titles {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .title {
    font-size: 17px;
    font-weight: 600;
    line-height: 1.25;
  }

  .subtitle {
    font-size: 13px;
    color: var(--text-secondary);
  }

  .buttons {
    display: flex;
    gap: 8px;
    flex-shrink: 0;
  }

  .icon {
    width: 44px;
    padding: 0;
    display: grid;
    place-items: center;
  }

  .progress {
    margin: 0 calc(-1 * var(--bleed, 0px));
    height: 4px;
    background: var(--border-subtle);
  }

  .progress span {
    display: block;
    height: 100%;
    background: var(--primary-color);
    transition: width 200ms ease;
  }
</style>
