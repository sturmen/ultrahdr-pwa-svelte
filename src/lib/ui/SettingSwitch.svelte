<script lang="ts">
  let {
    label,
    checked,
    testId,
    onChange,
  }: { label: string; checked: boolean; testId?: string; onChange: (checked: boolean) => void } = $props();
</script>

<label class="row switch-row">
  <span class="switch-label">{label}</span>
  <input
    type="checkbox"
    role="switch"
    {checked}
    data-testid={testId}
    onchange={(event) => onChange((event.currentTarget as HTMLInputElement).checked)}
  />
</label>

<style>
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    min-height: 52px;
    padding: 0 16px;
    font-size: 16px;
    cursor: pointer;
  }

  input {
    appearance: none;
    -webkit-appearance: none;
    position: relative;
    flex-shrink: 0;
    width: 52px;
    height: 32px;
    margin: 0;
    border-radius: 16px;
    background: var(--switch-off);
    cursor: pointer;
    transition: background-color 160ms ease;
  }

  input::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 28px;
    height: 28px;
    border-radius: 14px;
    background: #ffffff;
    transition: transform 160ms ease;
  }

  input:checked {
    background: var(--primary-color);
  }

  input:checked::after {
    transform: translateX(20px);
  }
</style>
