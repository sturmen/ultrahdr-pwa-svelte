<script lang="ts">
  let {
    id,
    label,
    value,
    options,
    testId,
    onChange,
  }: {
    id: string;
    label: string;
    value: string | number;
    options: ReadonlyArray<{ value: string | number; label: string }>;
    testId?: string;
    onChange: (value: string) => void;
  } = $props();
</script>

<div class="row">
  <label for={id}>{label}</label>
  <select
    {id}
    data-testid={testId}
    onchange={(event) => onChange((event.currentTarget as HTMLSelectElement).value)}
  >
    {#each options as option (option.value)}
      <option value={option.value} selected={String(option.value) === String(value)}>{option.label}</option>
    {/each}
  </select>
</div>

<style>
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 52px;
    padding: 4px 16px;
    font-size: 16px;
  }

  select {
    max-width: 60%;
    color: var(--text-secondary);
    background: transparent;
    text-align: right;
    padding-right: 0;
  }
</style>
