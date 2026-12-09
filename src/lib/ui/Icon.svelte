<script lang="ts">
  type IconName = 'add' | 'settings' | 'compare' | 'expand' | 'remove' | 'alert' | 'image';
  let { name, size = 20 }: { name: IconName; size?: number } = $props();
</script>

{#if name === 'alert'}
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 44 44" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 6l18 31H4z" /><path d="M22 18v9M22 32v.5" /></svg>
{:else if name === 'image'}
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 56 56" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="12" width="40" height="32" rx="6" /><path d="M8 36l11-10 9 8 6-5 14 11" /><circle cx="38" cy="22" r="3" /></svg>
{:else}
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    {#if name === 'add'}
      <path d="M10 4v12M4 10h12" />
    {:else if name === 'settings'}
      <path d="M3 6h8M15 6h2M3 14h2M9 14h8" /><circle cx="13" cy="6" r="2" /><circle cx="7" cy="14" r="2" />
    {:else if name === 'compare'}
      <path d="M7 5l-4 5 4 5M13 5l4 5-4 5" />
    {:else if name === 'expand'}
      <path d="M12 3h5v5M8 17H3v-5M17 3l-6 6M3 17l6-6" />
    {:else if name === 'remove'}
      <path d="M5 5l10 10M15 5L5 15" />
    {/if}
  </svg>
{/if}
