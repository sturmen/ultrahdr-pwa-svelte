<script lang="ts">
  let {
    allCount,
    thisName = null,
    scope = $bindable<'all' | 'this'>('all'),
    canShare,
    onShare,
    onDownload,
    onClose,
  }: {
    /** Finished images saved by "all". */
    allCount: number;
    /** The image in the preview, when it can be saved on its own. */
    thisName?: string | null;
    scope?: 'all' | 'this';
    canShare: boolean;
    onShare: () => void;
    onDownload: (asZip: boolean) => void;
    onClose: () => void;
  } = $props();

  let count = $derived(scope === 'this' ? 1 : allCount);
</script>

<div class="save" data-testid="export-sheet">
  <div class="top">
    <h2 id="save-title">Save</h2>
    <button type="button" class="text" onclick={onClose}>Done</button>
  </div>

  {#if thisName && allCount > 1}
    <fieldset class="scope">
      <legend class="visually-hidden">Images to save</legend>
      <label class:checked={scope === 'all'}>
        <input type="radio" name="save-scope" value="all" bind:group={scope} />
        <span>All finished ({allCount})</span>
      </label>
      <label class:checked={scope === 'this'}>
        <input type="radio" name="save-scope" value="this" bind:group={scope} />
        <span>This image</span>
      </label>
    </fieldset>
  {:else}
    <p class="summary">{count === 1 ? (thisName ?? '1 image') : `${count} images`}</p>
  {/if}

  <div class="actions">
    {#if canShare}
      <button type="button" class="primary" data-testid="save-share" onclick={onShare}>Share</button>
    {/if}
    {#if count > 1}
      <button type="button" class:primary={!canShare} class:raised={canShare} data-testid="save-zip" onclick={() => onDownload(true)}>
        Download ZIP
      </button>
      <button type="button" class="raised" data-testid="save-files" onclick={() => onDownload(false)}>Download files</button>
    {:else}
      <button type="button" class:primary={!canShare} class:raised={canShare} data-testid="save-files" onclick={() => onDownload(false)}>
        Download
      </button>
    {/if}
  </div>
</div>

<style>
  .save {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  h2 {
    margin: 0;
    font-size: 17px;
  }

  .summary {
    margin: 0;
    color: var(--text-secondary);
    font-size: 14px;
    overflow-wrap: anywhere;
  }

  .scope {
    display: flex;
    gap: 8px;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .scope label {
    flex: 1 1 0;
    position: relative;
    display: grid;
    place-items: center;
    min-height: 44px;
    border-radius: 22px;
    background: var(--surface-raised);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }

  .scope label.checked {
    background: var(--text-color);
    color: var(--bg-color);
  }

  .scope input {
    position: absolute;
    inset: 0;
    opacity: 0;
    margin: 0;
    cursor: pointer;
  }

  .scope label:has(input:focus-visible) {
    outline: 3px solid var(--primary-color);
    outline-offset: 2px;
  }

  .actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .actions button {
    min-height: 52px;
    border-radius: 26px;
    font-size: 16px;
  }
</style>
