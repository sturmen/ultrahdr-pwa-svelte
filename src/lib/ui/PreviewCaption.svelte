<script lang="ts">
  let { filename, detail = '', tone = 'normal' }: { filename: string; detail?: string; tone?: 'normal' | 'error' } = $props();
</script>

<div class="caption" data-testid="preview-caption">
  <span class="name">{filename}</span>
  {#if detail}<span class="detail" class:error={tone === 'error'}>{detail}</span>{/if}
</div>

<style>
  .caption {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-width: 0;
  }

  .name {
    font-size: 15px;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .detail {
    font-size: 13px;
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .detail.error {
    color: var(--error);
  }

  :global([data-layout='unfolded']) .caption,
  :global([data-layout='half-open']) .caption {
    justify-content: flex-start;
    gap: 0;
    font-size: 13px;
  }

  :global([data-layout='unfolded']) .name,
  :global([data-layout='half-open']) .name {
    font-size: 13px;
  }

  :global([data-layout='unfolded']) .detail::before,
  :global([data-layout='half-open']) .detail::before {
    content: ' · ';
    white-space: pre;
  }

  :global([data-layout='unfolded']) .detail,
  :global([data-layout='half-open']) .detail {
    color: var(--text-color);
  }
</style>
