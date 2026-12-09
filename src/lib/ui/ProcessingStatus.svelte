<script lang="ts">
  import {
    formatExecutionProviderLabel,
    formatMs,
    getSlowestStage,
  } from '../image-processor-progress.ts';
  import { isAiModelDownloadNote } from '../processor/pipeline-progress.ts';

  let {
    event,
    complete = false,
    statusLabel = '',
    statusNote = '',
    overallProgress = 0,
    stageProgress = 0,
    fileLabel = '',
    fileName = '',
    executionProvider = null,
    aiVisible = false,
    aiMessage = '',
    aiProgress = 0,
  }: {
    event: Record<string, any> | null;
    complete?: boolean;
    statusLabel?: string;
    statusNote?: string;
    overallProgress?: number;
    stageProgress?: number;
    fileLabel?: string;
    fileName?: string;
    executionProvider?: string | null;
    aiVisible?: boolean;
    aiMessage?: string;
    aiProgress?: number;
  } = $props();

  const whole = (value: unknown) => Math.max(0, Math.floor(Number(value)));
  let checkpointKnown = $derived(
    Number.isFinite(event?.gmnetCheckpointTilesCompleted) && Number.isFinite(event?.gmnetCheckpointTilesTotal),
  );
  let aiDownloading = $derived(isAiModelDownloadNote(aiMessage));
</script>

<div
  class="status"
  data-testid="pipeline-status"
  data-phase={event?.phase || ''}
  data-stage={event?.stage || ''}
  data-elapsed-ms={Math.round(event?.elapsedMs || 0)}
>
  {#if complete}
    <p class="title">Processing complete</p>
  {:else}
    <div class="row">
      <p class="title">{statusLabel}</p>
      <p class="title">{Math.round(overallProgress)}%</p>
    </div>
    {#if fileLabel}<p class="line">{fileLabel}</p>{/if}
    {#if fileName}<p class="line" data-testid="pipeline-file-name">Processing: {fileName}</p>{/if}
    <div
      class="track"
      data-testid="pipeline-progress"
      role="progressbar"
      aria-label="Encoding progress"
      aria-valuemin="0"
      aria-valuemax="100"
      aria-valuenow={Math.round(overallProgress)}
    >
      <span class="progress-fill" style={`width: ${Math.round(overallProgress)}%`}></span>
    </div>
    <div class="row">
      <p class="line">Stage {Math.round(stageProgress)}% • {event?.stage || 'pipeline'}</p>
      <p class="line">{formatMs(event?.elapsedMs)}</p>
    </div>

    {#if aiVisible}
      <div class="ai" data-testid="pipeline-ai-status">
        <div class="row">
          <p class="line">{aiMessage}</p>
          {#if aiDownloading}<p class="line">{Math.round(aiProgress)}%</p>{/if}
        </div>
        {#if aiDownloading}
          <div
            class="track"
            data-testid="pipeline-ai-progress"
            role="progressbar"
            aria-label="AI model progress"
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={Math.round(aiProgress)}
          >
            <span class="progress-fill" style={`width: ${Math.round(aiProgress)}%`}></span>
          </div>
        {:else}
          <div class="spinner" data-testid="pipeline-ai-spinner" aria-hidden="true"></div>
        {/if}
      </div>
    {:else if statusNote}
      <p class="line">{statusNote}</p>
    {/if}

    {#if executionProvider}
      <p class="line" data-testid="pipeline-execution-provider">
        GMNet runtime: {formatExecutionProviderLabel(executionProvider)}
      </p>
    {/if}
    {#if typeof event?.gmnetMemoryMode === 'string'}
      <p class="line" data-testid="pipeline-memory-mode">Memory mode: {event.gmnetMemoryMode}</p>
    {/if}
    {#if checkpointKnown}
      <p class="line" data-testid="pipeline-checkpoint-progress">
        Checkpoint progress: {whole(event?.gmnetCheckpointTilesCompleted)}/{whole(event?.gmnetCheckpointTilesTotal)}
      </p>
    {/if}
    {#if event?.gmnetCheckpointResumed === true}
      <p class="line" data-testid="pipeline-checkpoint-resumed">Resumed from checkpoint</p>
    {/if}
    {#if event?.phase === 'pipeline-complete'}
      <p class="line">Slowest stage: {getSlowestStage(event.stageDurationsMs) || 'n/a'}</p>
    {/if}
  {/if}
</div>

<style>
  .status {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .row {
    display: flex;
    justify-content: space-between;
    gap: 12px;
  }

  p {
    margin: 0;
  }

  .title {
    font-size: 15px;
    font-weight: 600;
  }

  .line {
    font-size: 13px;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }

  .track {
    height: 4px;
    border-radius: 2px;
    background: var(--border-subtle);
    overflow: hidden;
  }

  .progress-fill {
    display: block;
    height: 100%;
    background: var(--primary-color);
  }

  .ai {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .spinner {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 2px solid var(--border-subtle);
    border-top-color: var(--primary-color);
    animation: spin 0.9s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
