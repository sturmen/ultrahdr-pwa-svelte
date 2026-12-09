<script lang="ts">
  import { onDestroy } from 'svelte';
  import Icon from './Icon.svelte';
  import { containRect, dividerFromKey, dividerFromPointer, type Rect } from './compare-divider.ts';
  import { choosePreviewSources, supportsDynamicRangeLimit, type PreviewCardLike } from './preview-sources.ts';

  interface Card extends PreviewCardLike {
    queueId: number;
    filename: string;
    previewAlt: string;
  }

  let {
    card,
    statusText = '',
    progressPercent = null,
    divider = $bindable(50),
    loadFullOutput = true,
    loadOutputBlob,
    onExpand,
    onRemove,
    children,
  }: {
    card: Card | null;
    statusText?: string;
    progressPercent?: number | null;
    divider?: number;
    loadFullOutput?: boolean;
    loadOutputBlob: (queueId: number) => Promise<Blob | null>;
    onExpand?: () => void;
    onRemove?: () => void;
    children?: import('svelte').Snippet;
  } = $props();

  const rangeLimit = supportsDynamicRangeLimit();
  let stage: HTMLDivElement | null = $state(null);
  let photo: HTMLDivElement | null = $state(null);
  let stageSize = $state({ width: 0, height: 0 });
  let naturalSize = $state({ width: 0, height: 0 });
  let dragging = $state(false);
  let fullOutputUrl = $state('');
  let loadedKey = '';
  let loadRun = 0;

  let sources = $derived(card ? choosePreviewSources(card, fullOutputUrl, rangeLimit) : null);
  let photoRect: Rect = $derived(containRect(stageSize, naturalSize));

  function measureStage() {
    if (stage) stageSize = { width: stage.clientWidth, height: stage.clientHeight };
  }

  function measureNatural(event: Event) {
    const image = event.currentTarget as HTMLImageElement;
    naturalSize = { width: image.naturalWidth, height: image.naturalHeight };
  }

  $effect(() => {
    if (!stage) return;
    measureStage();
    const observer = new ResizeObserver(measureStage);
    observer.observe(stage);
    return () => observer.disconnect();
  });

  function releaseFullOutput() {
    if (fullOutputUrl) URL.revokeObjectURL(fullOutputUrl);
    fullOutputUrl = '';
  }

  $effect(() => {
    const key = card && card.hasComparePreview && loadFullOutput ? `${card.queueId}:${card.comparePreviewUrl}` : '';
    if (key === loadedKey) return;
    loadedKey = key;
    const run = ++loadRun;
    releaseFullOutput();
    if (!key || !card) return;
    const queueId = card.queueId;
    void loadOutputBlob(queueId).then((blob) => {
      if (blob && run === loadRun) fullOutputUrl = URL.createObjectURL(blob);
    });
  });

  onDestroy(() => {
    loadRun += 1;
    releaseFullOutput();
  });

  function moveTo(clientX: number) {
    if (!photo) return;
    const next = dividerFromPointer(clientX, photo.getBoundingClientRect());
    if (next !== null) divider = next;
  }

  function handlePointerDown(event: PointerEvent) {
    if (!sources?.compare || event.button !== 0) return;
    // Pointer capture would swallow clicks on the Remove and full-screen buttons.
    if ((event.target as Element | null)?.closest?.('.tools')) return;
    dragging = true;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    moveTo(event.clientX);
  }

  function handlePointerMove(event: PointerEvent) {
    if (dragging) moveTo(event.clientX);
  }

  function handlePointerUp() {
    dragging = false;
  }

  function handleKeyDown(event: KeyboardEvent) {
    const next = dividerFromKey(event.key, divider);
    if (next === null) return;
    event.preventDefault();
    divider = next;
  }
</script>

<div class="preview" data-testid="compare-preview">
  {#if children}
    <div class="preview-panel">{@render children()}</div>
  {:else if card && sources}
    <div
      class="stage"
      class:dragging
      bind:this={stage}
      onpointerdown={handlePointerDown}
      onpointermove={handlePointerMove}
      onpointerup={handlePointerUp}
      onpointercancel={handlePointerUp}
      role="presentation"
    >
      <div
        class="photo"
        bind:this={photo}
        data-testid="compare-photo"
        style={`left: ${photoRect.left}px; top: ${photoRect.top}px; width: ${photoRect.width}px; height: ${photoRect.height}px;`}
      >
        <img
          class="layer hdr"
          src={sources.hdrSrc}
          alt={card.previewAlt}
          data-testid="preview-hdr"
          draggable="false"
          onload={measureNatural}
        />
        {#if sources.compare}
          <img
            class="layer sdr"
            class:limited={sources.sdrLimited}
            src={sources.sdrSrc}
            alt=""
            aria-hidden="true"
            data-testid="preview-sdr"
            draggable="false"
            style={`clip-path: inset(0 ${100 - divider}% 0 0);`}
          />
          <div class="divider-line" data-testid="compare-divider-line" style={`left: ${divider}%;`} aria-hidden="true"></div>
          <button
            type="button"
            class="divider-handle"
            style={`left: ${divider}%;`}
            role="slider"
            aria-label="Drag to compare SDR and HDR"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={Math.round(divider)}
            aria-valuetext={`SDR ${Math.round(divider)}%`}
            data-testid="compare-divider"
            onkeydown={handleKeyDown}
          >
            <Icon name="compare" />
          </button>
        {/if}
      </div>
      {#if sources.compare}
        <span class="tag sdr-tag" aria-hidden="true">SDR</span>
        <span class="tag hdr-tag" aria-hidden="true">HDR</span>
      {:else if statusText}
        <div class="status-overlay" data-testid="preview-status">
          {#if progressPercent !== null}
            <div
              class="ring"
              role="progressbar"
              aria-label={`${card.filename} progress`}
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow={progressPercent}
              style={`--progress:${progressPercent};`}
            ></div>
          {/if}
          <span>{statusText}</span>
        </div>
      {/if}
      <div class="tools">
        {#if onRemove}
          <button type="button" aria-label={`Remove ${card.filename}`} data-testid="preview-remove" onclick={onRemove}>
            <Icon name="remove" />
          </button>
        {/if}
        {#if onExpand}
          <button type="button" aria-label="Open full screen" data-testid="preview-expand" onclick={onExpand}>
            <Icon name="expand" />
          </button>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .preview {
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--surface-sunken);
    border-radius: inherit;
  }

  .preview-panel {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
  }

  .stage {
    position: absolute;
    inset: 0;
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
  }

  .stage.dragging {
    cursor: ew-resize;
  }

  .photo {
    position: absolute;
  }

  .layer {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    pointer-events: none;
  }

  .layer.sdr.limited {
    dynamic-range-limit: standard;
  }

  .divider-line {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: #ffffff;
    pointer-events: none;
  }

  .divider-handle {
    position: absolute;
    top: 50%;
    width: 44px;
    height: 44px;
    margin: -22px 0 0 -22px;
    padding: 0;
    border-radius: 22px;
    background: #ffffff;
    color: #111214;
    display: grid;
    place-items: center;
    cursor: ew-resize;
    touch-action: none;
  }

  .divider-handle:focus-visible {
    outline-offset: 3px;
  }

  .tag {
    position: absolute;
    top: 12px;
    padding: 4px 10px;
    border-radius: 12px;
    font-size: 12px;
    font-weight: 600;
    pointer-events: none;
  }

  .sdr-tag {
    left: 12px;
    background: rgba(17, 18, 20, 0.8);
    color: var(--text-color);
  }

  .hdr-tag {
    right: 12px;
    background: var(--primary-color);
    color: var(--text-on-primary);
  }

  .status-overlay {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 12px;
    background: rgba(17, 18, 20, 0.55);
    font-size: 15px;
    font-weight: 600;
  }

  .ring {
    width: 56px;
    height: 56px;
    border-radius: 50%;
    background: conic-gradient(var(--primary-color) calc(var(--progress) * 1%), rgba(255, 255, 255, 0.2) 0);
    mask: radial-gradient(circle, transparent 22px, #000 23px);
    -webkit-mask: radial-gradient(circle, transparent 22px, #000 23px);
  }

  .tools {
    position: absolute;
    right: 12px;
    bottom: 12px;
    display: flex;
    gap: 8px;
  }

  .tools button {
    width: 44px;
    height: 44px;
    padding: 0;
    display: grid;
    place-items: center;
    background: rgba(17, 18, 20, 0.8);
  }

  :global(:is([data-layout='unfolded'], [data-layout='half-open'])) .tools {
    bottom: 64px;
  }
</style>
