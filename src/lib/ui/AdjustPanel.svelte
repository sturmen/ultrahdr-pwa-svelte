<script lang="ts">
  import { MAX_CONTENT_BOOST_STOPS_RANGE } from '../max-content-boost.js';
  import { QUALITY_OPTIONS } from './adjust-options.ts';

  let {
    quality,
    boostStops,
    rotation,
    showTitle = true,
    showDone = false,
    boostNote = '',
    staleCount = 0,
    onQuality,
    onBoost,
    onRotation,
    onReset,
    onReprocess,
    onDone,
  }: {
    quality: number;
    boostStops: number;
    rotation: number;
    showTitle?: boolean;
    showDone?: boolean;
    boostNote?: string;
    staleCount?: number;
    onQuality: (value: number) => void;
    onBoost: (value: number) => void;
    onRotation: (value: number) => void;
    onReset: () => void;
    onReprocess: () => void;
    onDone?: () => void;
  } = $props();
</script>

<div class="adjust" class:in-sheet={showDone} data-testid="adjust-panel">
  {#if showTitle}
    <div class="title-row">
      <h2 id="adjust-title">Adjust</h2>
      <button type="button" class="text" data-testid="adjust-reset" onclick={onReset}>Reset</button>
    </div>
  {/if}

  <fieldset class="presets">
    <legend class="visually-hidden">Quality</legend>
    {#each QUALITY_OPTIONS as option (option.value)}
      <label class="segment" class:checked={quality === option.value}>
        <input
          type="radio"
          name="quality"
          value={option.value}
          checked={quality === option.value}
          data-testid={`quality-${option.label.toLowerCase()}`}
          onchange={() => onQuality(option.value)}
        />
        <span>{option.label}</span>
      </label>
    {/each}
  </fieldset>

  <div class="card controls">
    <label class="slider">
      <span class="slider-label"><span>HDR strength</span><span class="value">+{boostStops.toFixed(1)} stops</span></span>
      <input
        type="range"
        id="boost"
        aria-label="HDR strength"
        aria-valuetext={`+${boostStops.toFixed(1)} stops`}
        min={MAX_CONTENT_BOOST_STOPS_RANGE.min}
        max={MAX_CONTENT_BOOST_STOPS_RANGE.max}
        step={MAX_CONTENT_BOOST_STOPS_RANGE.step}
        value={boostStops}
        oninput={(event) => onBoost(Number((event.currentTarget as HTMLInputElement).value))}
      />
    </label>
    {#if boostNote}<p class="note" data-testid="boost-note">{boostNote}</p>{/if}
    <label class="slider">
      <span class="slider-label"><span>Rotation</span><span class="value">{rotation}°</span></span>
      <input
        type="range"
        id="rotation"
        aria-label="Rotation"
        aria-valuetext={`${rotation} degrees`}
        min="0"
        max="270"
        step="90"
        value={rotation}
        oninput={(event) => onRotation(Number((event.currentTarget as HTMLInputElement).value))}
      />
    </label>
  </div>

  {#if staleCount > 0}
    <div class="stale" data-testid="stale-reprocess-prompt">
      <span>{staleCount} outdated</span>
      <button type="button" class="primary" onclick={onReprocess}>Reprocess</button>
    </div>
  {/if}

  {#if showDone}
    <div class="spacer"></div>
    <button type="button" class="raised done" onclick={onDone}>Done</button>
  {/if}
</div>

<style>
  .adjust {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-height: 0;
  }

  .title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 44px;
  }

  h2 {
    margin: 0;
    font-size: 17px;
  }

  .title-row .text {
    padding: 0 16px;
    margin-right: -16px;
  }

  .presets {
    display: flex;
    gap: 6px;
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }

  .segment {
    flex: 1 1 0;
    position: relative;
    display: grid;
    place-items: center;
    min-height: 44px;
    min-width: 0;
    padding: 0 2px;
    border-radius: 22px;
    background: var(--surface-raised);
    color: var(--text-color);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }

  .segment.checked {
    background: var(--primary-color);
    color: var(--text-on-primary);
  }

  .segment input {
    position: absolute;
    inset: 0;
    opacity: 0;
    margin: 0;
    cursor: pointer;
  }

  .segment:has(input:focus-visible) {
    outline: 3px solid var(--primary-color);
    outline-offset: 2px;
  }

  .in-sheet .controls {
    padding: 0;
    background: none;
  }

  .controls {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .slider {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 13px;
    color: var(--text-secondary);
  }

  .slider-label {
    display: flex;
    justify-content: space-between;
  }

  .value {
    color: var(--text-color);
  }

  .note {
    margin: 0;
    font-size: 13px;
    color: var(--text-secondary);
  }

  .stale {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 14px;
    color: var(--text-secondary);
  }

  .spacer {
    flex-grow: 1;
  }

  .done {
    min-height: 52px;
    border-radius: 26px;
    font-size: 16px;
  }
</style>
