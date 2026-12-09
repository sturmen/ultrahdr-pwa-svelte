<script lang="ts">
  import type { Snippet } from 'svelte';
  import SettingSelect from './SettingSelect.svelte';
  import SettingSwitch from './SettingSwitch.svelte';
  import { QUALITY_OPTIONS, type SettingsValues } from './adjust-options.ts';

  let {
    values,
    showWebGl,
    appVersion = '',
    hasImages = false,
    onChange,
    onDone,
    onDebugReport,
    onRemoveAll,
    onAbout,
    advanced,
  }: {
    values: SettingsValues;
    showWebGl: boolean;
    appVersion?: string;
    hasImages?: boolean;
    onChange: (key: keyof SettingsValues, value: number | string | boolean) => void;
    onDone: () => void;
    onDebugReport: () => void;
    onRemoveAll: () => void;
    onAbout?: () => void;
    /** Offline readiness and processing status, shown under Advanced. */
    advanced?: Snippet;
  } = $props();

  let backendOptions = $derived([
    { value: 'auto', label: 'Auto' },
    { value: 'webgpu', label: 'WebGPU' },
    ...(showWebGl ? [{ value: 'webgl', label: 'WebGL' }] : []),
    { value: 'wasm', label: 'WASM' },
  ]);
  const checkpointOptions = [
    { value: 'auto', label: 'Auto' },
    { value: 'force', label: 'Always' },
    { value: 'off', label: 'Off' },
  ];
</script>

<div class="settings" data-testid="advanced-settings">
  <div class="top">
    <h1 id="settings-title">Settings</h1>
    <button type="button" onclick={onDone}>Done</button>
  </div>

  <h2 class="group-title">Output</h2>
  <div class="group">
    <SettingSelect
      id="quality"
      label="Quality"
      value={values.quality}
      options={QUALITY_OPTIONS}
      testId="settings-quality"
      onChange={(value) => onChange('quality', Number(value))}
    />
  </div>

  <h2 class="group-title">Metadata</h2>
  <div class="group">
    <SettingSwitch
      label="Strip EXIF metadata"
      checked={values.stripExif}
      testId="settings-strip-exif"
      onChange={(checked) => onChange('stripExif', checked)}
    />
  </div>

  <h2 class="group-title">Gain map</h2>
  <div class="group">
    <SettingSwitch
      label="Discard existing gain maps"
      checked={values.discardGainMap}
      testId="settings-discard-gain-map"
      onChange={(checked) => onChange('discardGainMap', checked)}
    />
    <SettingSelect
      id="backend-preference-select"
      label="Inference backend"
      value={values.backendPreference}
      options={backendOptions}
      testId="backend-preference-select"
      onChange={(value) => onChange('backendPreference', value)}
    />
  </div>

  <h2 class="group-title">Advanced</h2>
  <div class="group">
    <SettingSelect
      id="gmnet-memory-mode-select"
      label="Checkpointing"
      value={values.checkpointing}
      options={checkpointOptions}
      testId="gmnet-memory-mode-select"
      onChange={(value) => onChange('checkpointing', value)}
    />
    {#if values.keepScreenAwake !== null}
      <SettingSwitch
        label="Keep screen awake"
        checked={values.keepScreenAwake}
        testId="settings-keep-awake"
        onChange={(checked) => onChange('keepScreenAwake', checked)}
      />
    {/if}
    <button type="button" class="row-button" data-testid="open-debug-report" onclick={onDebugReport}>
      Send debug report
    </button>
    {#if hasImages}
      <button type="button" class="row-button danger" data-testid="results-discard-all" onclick={onRemoveAll}>
        Remove all images
      </button>
    {/if}
  </div>
  {#if advanced}
    <div class="group padded">{@render advanced()}</div>
  {/if}

  <h2 class="group-title">About</h2>
  <div class="group">
    {#if onAbout}
      <button type="button" class="row-button" data-testid="app-about-link" onclick={onAbout}>About</button>
    {/if}
    <a class="row-link" href="https://gregbenzphotography.com/hdr/#whatishdr">What is HDR?</a>
    <a class="row-link" href="https://github.com/sturmen/ultrahdr-pwa-svelte">Source code</a>
    {#if appVersion}<p class="version" data-testid="app-version">Version {appVersion}</p>{/if}
  </div>
</div>

<style>
  .settings {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 44px;
  }

  .group-title {
    margin: 6px 0 0;
    padding: 0 16px;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .group {
    display: flex;
    flex-direction: column;
    border-radius: var(--radius-lg);
    background: var(--surface-color);
    overflow: hidden;
  }

  .group.padded {
    gap: 12px;
    padding: 16px;
  }

  .row-button,
  .row-link {
    display: flex;
    align-items: center;
    width: 100%;
    min-height: 52px;
    padding: 0 16px;
    border-radius: 0;
    background: transparent;
    color: var(--text-color);
    font-size: 16px;
    font-weight: 400;
    text-align: left;
  }

  .row-button.danger {
    color: var(--error);
  }

  .row-link:hover {
    text-decoration: none;
    background: var(--surface-raised);
  }

  .version {
    margin: 0;
    padding: 14px 16px;
    font-size: 14px;
    color: var(--text-secondary);
  }
</style>
