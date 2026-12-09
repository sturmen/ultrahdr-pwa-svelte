<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { LayoutMode } from '../layout/layout-mode.ts';

  /**
   * One DOM for every layout. Each part keeps its element while CSS grid areas
   * move it, so selection, divider position and scroll position survive a re-flow.
   */
  let {
    layout,
    adjustOpen = false,
    empty = false,
    headerPane,
    previewPane,
    captionPane,
    queuePane,
    adjustPane,
    actionsPane,
    dropHintPane,
  }: {
    layout: LayoutMode;
    adjustOpen?: boolean;
    empty?: boolean;
    headerPane: Snippet;
    previewPane: Snippet;
    captionPane?: Snippet;
    queuePane?: Snippet;
    adjustPane?: Snippet;
    actionsPane?: Snippet;
    dropHintPane?: Snippet;
  } = $props();
</script>

<div
  class="shell"
  data-layout={layout}
  data-adjust-open={adjustOpen ? 'true' : 'false'}
  data-empty={empty ? 'true' : 'false'}
  data-testid="editor-shell"
>
  <div class="area header">{@render headerPane()}</div>
  <div class="area preview">{@render previewPane()}</div>
  {#if captionPane}<div class="area caption">{@render captionPane()}</div>{/if}
  {#if queuePane}<div class="area queue">{@render queuePane()}</div>{/if}
  {#if adjustPane}
    <section class="area adjust" aria-label="Adjust" data-testid="adjust-region">{@render adjustPane()}</section>
  {/if}
  {#if actionsPane}<div class="area actions">{@render actionsPane()}</div>{/if}
  {#if dropHintPane}<div class="area drop-hint">{@render dropHintPane()}</div>{/if}
  <div class="area hinge" aria-hidden="true"><span></span></div>
</div>

<style>
  .shell {
    --seg0-w: env(viewport-segment-width 0 0, 50%);
    --seg0-h: env(viewport-segment-height 0 0, 50%);
    --hinge-w: calc(env(viewport-segment-left 1 0, 50%) - env(viewport-segment-right 0 0, 50%));
    --hinge-h: calc(env(viewport-segment-top 0 1, 50%) - env(viewport-segment-bottom 0 0, 50%));
    --safe-top: env(safe-area-inset-top, 0px);
    --safe-bottom: env(safe-area-inset-bottom, 0px);
    position: relative;
    display: grid;
    width: 100%;
    height: 100vh;
    height: 100dvh;
    overflow: hidden;
    background: var(--bg-color);
  }

  .area {
    min-width: 0;
    min-height: 0;
  }

  .header {
    grid-area: header;
  }

  .preview {
    grid-area: preview;
    display: flex;
    flex-direction: column;
  }

  .caption {
    grid-area: caption;
  }

  .queue {
    grid-area: queue;
    display: flex;
    flex-direction: column;
  }

  .adjust {
    grid-area: adjust;
  }

  .actions {
    grid-area: actions;
  }

  .drop-hint {
    grid-area: drop;
    display: none;
  }

  .hinge {
    grid-area: hinge;
    display: none;
    background: var(--hinge-color);
    justify-content: center;
    align-items: center;
  }

  .shell[data-empty='true'] :is(.caption, .queue, .adjust, .drop-hint) {
    display: none;
  }

  /* Compact: header, image, caption, thumbnail strip, actions at thumb reach. */
  .shell[data-layout='compact'] {
    grid-template-columns: 100%;
    grid-template-rows: auto minmax(0, 1fr) auto auto auto;
    grid-template-areas: 'header' 'preview' 'caption' 'queue' 'actions';
  }

  .shell[data-layout='compact'] .header {
    padding: var(--safe-top) 16px 0;
    --bleed: 16px;
  }

  .shell[data-layout='compact'] .caption {
    padding: 12px 16px;
  }

  .shell[data-layout='compact'] .actions {
    padding: 12px 16px calc(28px + var(--safe-bottom));
    border-top: 1px solid var(--border-subtle);
  }

  .shell[data-layout='compact'] .adjust {
    display: none;
  }

  .shell[data-layout='compact'][data-empty='true'] {
    grid-template-rows: auto minmax(0, 1fr) auto;
    grid-template-areas: 'header' 'preview' 'actions';
    row-gap: 16px;
  }

  .shell[data-layout='compact'][data-empty='true'] .preview {
    padding: 0 16px;
  }

  .shell[data-layout='compact'][data-empty='true'] .actions {
    padding-top: 0;
    border-top: 0;
  }

  /* Compact Adjust sheet over the lower half; the image stays visible above it. */
  .shell[data-layout='compact'][data-adjust-open='true'] {
    grid-template-rows: 47% minmax(0, 1fr);
    grid-template-areas: 'preview' 'adjust';
  }

  .shell[data-layout='compact'][data-adjust-open='true'] :is(.header, .caption, .queue, .actions) {
    display: none;
  }

  .shell[data-layout='compact'][data-adjust-open='true'] .adjust {
    display: flex;
    flex-direction: column;
    position: relative;
    margin-top: -20px;
    padding: 8px 16px calc(28px + var(--safe-bottom));
    border-radius: 24px 24px 0 0;
    background: var(--surface-color);
    overflow-y: auto;
  }

  .shell[data-layout='compact'][data-adjust-open='true'] .adjust > :global(*) {
    flex-grow: 1;
  }

  .shell[data-layout='compact'][data-adjust-open='true'] .adjust::before {
    content: '';
    display: block;
    width: 36px;
    height: 5px;
    margin: 0 auto 8px;
    flex-shrink: 0;
    border-radius: 3px;
    background: var(--border-dashed);
  }

  /* Medium: image, then queue, adjustments and Save all. */
  .shell[data-layout='medium'] {
    grid-template-columns: minmax(0, 1fr) 320px;
    grid-template-rows: auto minmax(0, max-content) auto minmax(0, 1fr) auto;
    grid-template-areas:
      'preview header'
      'preview queue'
      'preview adjust'
      'preview .'
      'caption actions';
    gap: 12px 16px;
    padding: calc(16px + var(--safe-top)) 16px calc(16px + var(--safe-bottom));
  }

  .shell[data-layout='medium'] .preview,
  .shell[data-layout='expanded'] .preview {
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  /* Expanded: queue, image, Adjust inspector. */
  .shell[data-layout='expanded'] {
    grid-template-columns: 280px minmax(0, 1fr) 300px;
    grid-template-rows: auto minmax(0, max-content) minmax(0, 1fr) auto;
    grid-template-areas:
      'header preview adjust'
      'queue preview adjust'
      'queue preview actions'
      'drop caption actions';
  }

  .shell[data-layout='expanded']::before,
  .shell[data-layout='expanded']::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--border-subtle);
    pointer-events: none;
  }

  .shell[data-layout='expanded']::before {
    left: 280px;
  }

  .shell[data-layout='expanded']::after {
    right: 300px;
  }

  .shell[data-layout='expanded'] .header {
    padding: calc(16px + var(--safe-top)) 16px 8px;
  }

  .shell[data-layout='expanded'] .queue {
    padding: 0 16px;
  }

  .shell[data-layout='expanded'] .drop-hint {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    padding: 16px;
  }

  .shell[data-layout='expanded'] .preview {
    margin: calc(16px + var(--safe-top)) 16px 0;
  }

  .shell[data-layout='expanded'] .caption {
    padding: 12px 16px 16px;
  }

  .shell[data-layout='expanded'] .adjust {
    padding: calc(16px + var(--safe-top)) 16px 0;
  }

  .shell[data-layout='expanded'] .actions {
    align-self: end;
    padding: 16px;
  }

  /* Unfolded (vertical hinge): image on one segment, everything touchable on the other. */
  .shell[data-layout='unfolded'] {
    grid-template-columns: var(--seg0-w) var(--hinge-w) minmax(0, 1fr);
    grid-template-rows: auto minmax(0, max-content) auto minmax(0, 1fr) auto;
    grid-template-areas:
      'preview hinge header'
      'preview hinge queue'
      'preview hinge adjust'
      'preview hinge .'
      'preview hinge actions';
  }

  .shell[data-layout='unfolded'] :is(.header, .queue, .adjust, .actions) {
    margin: 0 16px;
  }

  .shell[data-layout='unfolded'] .header {
    padding-top: calc(10px + var(--safe-top));
  }

  .shell[data-layout='unfolded'] .adjust {
    margin-top: 16px;
  }

  .shell[data-layout='unfolded'] .actions {
    margin-bottom: calc(16px + var(--safe-bottom));
  }

  /* Half-open (horizontal hinge): image on the upright half, controls on the flat half. */
  .shell[data-layout='half-open'] {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    grid-template-rows: var(--seg0-h) var(--hinge-h) auto minmax(0, max-content) minmax(0, 1fr) auto;
    grid-template-areas:
      'preview preview'
      'hinge hinge'
      'header adjust'
      'queue adjust'
      'queue .'
      'queue actions';
    column-gap: 24px;
  }

  .shell[data-layout='half-open'] :is(.header, .queue) {
    margin-left: 24px;
  }

  .shell[data-layout='half-open'] :is(.adjust, .actions) {
    margin-right: 24px;
  }

  .shell[data-layout='half-open'] .header {
    padding-top: 10px;
  }

  .shell[data-layout='half-open'] .adjust {
    margin-top: 16px;
  }

  .shell[data-layout='half-open'] :is(.queue, .actions) {
    margin-bottom: calc(24px + var(--safe-bottom));
  }

  .shell:is([data-layout='unfolded'], [data-layout='half-open']) .hinge {
    display: flex;
  }

  .shell[data-layout='unfolded'] .hinge span {
    height: 100%;
    border-left: 1px dashed #4a4c53;
  }

  .shell[data-layout='half-open'] .hinge span {
    width: 100%;
    border-top: 1px dashed #4a4c53;
  }

  /* On a hinge the caption sits on the image so it never leaves the image segment. */
  .shell:is([data-layout='unfolded'], [data-layout='half-open']) .caption {
    grid-area: preview;
    align-self: end;
    justify-self: start;
    z-index: 1;
    margin: 0 12px 16px;
    padding: 6px 12px;
    border-radius: 14px;
    background: rgba(17, 18, 20, 0.8);
    pointer-events: none;
  }

  .shell:is([data-layout='medium'], [data-layout='expanded'], [data-layout='unfolded'], [data-layout='half-open'])[data-empty='true']
    .preview {
    padding: 16px;
  }
</style>
