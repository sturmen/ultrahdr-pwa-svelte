<script lang="ts">
  import Icon from './Icon.svelte';

  let {
    title = "Couldn't convert",
    filename,
    reason,
    retryLabel = 'Retry',
    onRemove,
    onCopy,
    onRetry,
  }: {
    title?: string;
    filename: string;
    reason: string;
    retryLabel?: string;
    onRemove: () => void;
    onCopy: () => void;
    onRetry: () => void;
  } = $props();
</script>

<div class="failed" data-testid="failed-item-panel">
  <span class="icon"><Icon name="alert" size={44} /></span>
  <h2>{title}</h2>
  <p class="reason" data-testid="failed-item-reason">{filename}: {reason}</p>
  <div class="actions">
    <button type="button" class="raised" onclick={onRemove}>Remove</button>
    <button type="button" class="raised" onclick={onCopy}>Copy details</button>
    <button type="button" class="primary" onclick={onRetry}>{retryLabel}</button>
  </div>
</div>

<style>
  .failed {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 24px;
    text-align: center;
  }

  .icon {
    color: var(--error);
    display: flex;
  }

  h2 {
    margin: 0;
    font-size: 20px;
  }

  .reason {
    margin: 0;
    max-width: 280px;
    font-size: 14px;
    line-height: 20px;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    padding-top: 8px;
  }

  .actions button {
    padding: 0 20px;
  }
</style>
