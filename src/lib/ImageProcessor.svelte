<script lang="ts">
  import { createEventDispatcher, onMount, tick } from "svelte";
  import DiagnosticsReportDialog from "./DiagnosticsReportDialog.svelte";
  import DropZone from "./DropZone.svelte";
  import MobileInferenceWarningDialog from "./MobileInferenceWarningDialog.svelte";
  import OfflineReadinessCard from "./OfflineReadinessCard.svelte";
  import AdjustPanel from "./ui/AdjustPanel.svelte";
  import Icon from "./ui/Icon.svelte";
  import ComparePreview from "./ui/ComparePreview.svelte";
  import EditorShell from "./ui/EditorShell.svelte";
  import FailedItemPanel from "./ui/FailedItemPanel.svelte";
  import PickerButtons from "./ui/PickerButtons.svelte";
  import PreviewCaption from "./ui/PreviewCaption.svelte";
  import ProcessingStatus from "./ui/ProcessingStatus.svelte";
  import QueueHeader from "./ui/QueueHeader.svelte";
  import QueueList from "./ui/QueueList.svelte";
  import SaveSheet from "./ui/SaveSheet.svelte";
  import SettingsPanel from "./ui/SettingsPanel.svelte";
  import Sheet from "./ui/Sheet.svelte";
  import { DEFAULT_QUALITY, DEFAULT_ROTATION } from "./ui/adjust-options.ts";
  import {
    captionDetail,
    describeItem,
    listStatus,
    saveAction,
    summarizeBatch,
  } from "./ui/queue-presentation.ts";
  import { createLayoutModeStore } from "./layout/viewport-facts.ts";
  import type { LayoutMode } from "./layout/layout-mode.ts";
  import PhotoViewer from "./ui/PhotoViewer.svelte";
  import { getCapabilities } from "./capabilities.js";
  import { getProcessingProfile } from "./capabilities.js";
  import {
    clampMaxContentBoostStops,
    convertStopsToMaxContentBoost,
    DEFAULT_MAX_CONTENT_BOOST_STOPS,
    MAX_CONTENT_BOOST_STOPS_RANGE,
  } from "./max-content-boost.js";
  import { releaseResultUrls } from "./result-management";
  import {
    clearSessionQueuePayloads,
    clearQueueState,
    deleteQueuePayloads,
    getQueueInputFile,
    getQueueOutputBlob,
    getQueueOutputPreviewBlob,
    getQueuePreviewBlob,
    loadQueueState,
    normalizePersistedQueueState,
    shouldPauseForStorageWrite,
    storeQueueInputFile,
    storeQueueOutputBlob,
    storeQueueOutputPreviewBlob,
    storeQueuePreviewBlob,
    storeQueueState,
  } from "./share-store.ts";
  import {
    createWorkflowState,
    mapLegacyWorkflowStateToMode,
    QUEUE_ITEM_STATES,
    reduceWorkflowState,
    selectMayClaimNextQueueItem,
    selectNextClaimableQueueItem,
    selectExportableQueueIds,
    selectShouldSuppressQueueStart,
    selectWorkflowCards,
    WORKFLOW_EVENTS,
    WORKFLOW_STATES,
    transitionWorkflow,
  } from "./workflow-state";
  import { clearQueueBadge, setQueueBadge } from "./badge.ts";
  import {
    acquireProcessingLock,
    releaseProcessingLock,
  } from "./processing-lock.js";
  import {
    DEFAULT_PROCESSING_PREFERENCES,
    loadProcessingPreferences,
    normalizeProcessingPreferences,
    resolveCheckpointingForRun,
    saveProcessingPreferences,
  } from "./processing-preferences.ts";
  import { isChromiumRuntime } from "./runtime-browser.ts";
  import {
    classifyInputProcessingPath,
    probeInputProcessingPathFromHeaders,
  } from "./processing-path.js";
  import {
    createPreviewBlobFromImageBlob,
    createInputPreviewTask,
    INPUT_PREVIEW_PLACEHOLDER_URL,
  } from "./input-preview.ts";
  import {
    isMobileInferenceAcknowledgementValid,
    isSupportedDesktopChromeBrowser,
    MOBILE_INFERENCE_ACKNOWLEDGEMENT,
  } from "./image-processor-gate.ts";
  import { deriveQueueUiState } from "./image-processor-queue.ts";
  import {
    createQueueTaskRegistry,
    createQueueTokenRegistry,
  } from "./queue-processing-lease.ts";
  import {
    formatMs,
    formatExecutionProviderLabel,
    getSlowestStage,
  } from "./image-processor-progress.ts";
  import {
    buildMemoryDiagnosticsReport,
    classifyMemoryIssue,
    consumeRecoveredDiagnosticsReport,
    copyDiagnosticsReport,
    type DiagnosticsInputFileSummary,
    type DiagnosticsPipelineBreadcrumbSummary,
    type DiagnosticsProcessingSnapshot,
    getSharedDiagnosticsRecorder,
    serializeDiagnosticsReport,
    shareDiagnosticsReport,
  } from "./diagnostics.ts";
  import {
    recordLifecycleDiagnostics,
    recordPipelineDiagnostics,
    recordQueueDiagnostics,
    recordRuntimeDiagnostics,
    recordStorageDiagnostics,
    recordUserDiagnostics,
  } from "./diagnostics-events.ts";
  import { bumpAppMountCounter } from "./app-mount-counter.ts";
  import { ACCEPTED_IMAGE_INPUT_TYPES } from "./image-family.ts";
  import type { OfflineReadinessState } from "./offline-readiness.ts";
  import {
    createPipelineProgressState,
    isAiModelDownloadNote,
    normalizeExecutionProvider,
    normalizeProcessingPath,
    reducePipelineProgress,
  } from "./processor/pipeline-progress.ts";
  import {
    buildPipelineBreadcrumbPayload,
    buildPipelineBreadcrumbSummary,
    pipelineBreadcrumbKey,
    shouldRecordPipelineBreadcrumb,
  } from "./processor/pipeline-breadcrumbs.ts";
  import {
    buildInputDiagnosticsSummary,
    buildOfflineReadinessDiagnosticsSnapshot,
    buildProcessingDiagnosticsSnapshot as buildProcessingSnapshotFromState,
  } from "./processor/diagnostics-snapshot.ts";
  import { createResultExporter } from "./processor/result-export.ts";
  import {
    inferWorkflowStateFromQueue,
    restoreQueueFromSnapshot,
    summarizeQueueRestore,
  } from "./processor/queue-restore.ts";
  import {
    classifyPreviewError,
    createUnavailablePreviewBlob,
    revokePreviewUrl,
    summarizePreviewError,
  } from "./processor/preview-errors.ts";
  import {
    installAutomationApi,
    normalizeAutomationFiles,
    type AutomationEnqueueFilesOptions,
    type AutomationEnqueueFilesResult,
  } from "./processor/automation-api.ts";
  import { createWakeLock } from "./processor/wake-lock.ts";
  import { queueNonUrgentTask } from "./processor/background-task.ts";

  export let files = [];
  export let launchSource = "regular";
  export let launchIntent = { action: null, tab: null };
  export let runtime = null;
  export let runtimeExecutionProvider = null;
  export let pwaUpdateState = null;
  export let onValidateOfflineReadiness = () => {};
  export let onRepairOfflineReadiness = () => {};
  export let appVersion = "";
  export let runtimeStatusText = "";
  export let onOpenAbout = undefined;

  let maxContentBoostStops = DEFAULT_MAX_CONTENT_BOOST_STOPS;

  let rotation = 0;
  let quality = 0.95;
  let discardGainMap = false;
  let stripExif = false;
  let keepScreenAwake = true;
  let backendPreference = "auto";
  let gmnetCheckpointingPreference = "auto";

  let processing = false;
  let results = [];
  let queue = [];
  let nextQueueId = 0;
  let workflowState = WORKFLOW_STATES.EMPTY;
  let settingsVersion = 1;
  let staleCount = 0;
  let showStalePrompt = false;
  let queueRestoreNotice = null;
  let backgroundProcessingNotice = null;

  let error = null;
  let notice = null;
  let noticeTimer = null;
  let selectedQueueIds = new Set();
  let latestPipelineEvent = null;
  let lastRecordedPipelineBreadcrumbKey = null;
  let recentPipelineBreadcrumbs: DiagnosticsPipelineBreadcrumbSummary[] = [];
  let activeAbortController = null;
  let processingRunId = 0;
  let queueLoopActive = false;
  let queueRunnerState = createWorkflowState();
  let pauseRequested = false;
  let resumeRequestedFromLaunch = false;
  let cancelCurrentRequested = false;
  let currentQueueId = null;
  let launchIntentConsumed = false;
  let lastBadgeCount = null;
  let lastReportedProcessingBusy = null;

  /** "none" | "settings" | "export" */
  let openSheet = "none";
  let layoutMode: LayoutMode = "compact";
  let activeQueueId = null;
  let dividerPosition = 50;
  let adjustOpen = false;
  let savedQueueIds = new Set();
  let saveScope = "all";
  let viewerOpen = false;
  let viewerIndex = -1;
  const activeQueueLaunchLeases = createQueueTokenRegistry();
  const activeQueueProcessTasks = createQueueTaskRegistry<Blob>();
  let queueControlVisibility = "hidden";
  let failedQueueCount = 0;
  let hasRotationStaleResults = false;
  let showPipelineStatusCard = false;
  let showPipelineCompleteSummary = false;
  let progressState = createPipelineProgressState();
  let backendRestartPending = false;
  let backendRestartAwaitingPathDecision = false;
  let processingPathByQueueId = new Map();
  let persistTaskPending = false;
  let pendingMobileInferenceFiles = [];
  let mobileInferenceWarningOpen = false;
  let mobileInferenceChallengeValue = "";
  let mobileInferenceAcknowledgedForSession = false;
  let diagnosticsReportOpen = false;
  let diagnosticsReport = null;
  let diagnosticsReportText = "";
  let activeInputDiagnostics: DiagnosticsInputFileSummary | null = null;
  let lastPageHideAt: number | null = null;
  let workflowCards = [];
  let exportableQueueIds = new Set();

  const capabilities = getCapabilities();
  const processingProfile = getProcessingProfile(capabilities);
  const diagnosticsRecorder = getSharedDiagnosticsRecorder(globalThis);
  const dispatch = createEventDispatcher();
  const resultExporter = createResultExporter({
    loadResultBlob: getQueueOutputBlob,
    notify: (message) => setNotice(message),
  });
  const deferredPreviewFailureKeys = new Set();
  const queueArtifactRetentionPolicy =
    capabilities.isIOS && processingProfile.memoryTier === "low"
      ? "low-memory-ios"
      : "default";
  const shouldAggressivelyReleaseQueueArtifacts =
    queueArtifactRetentionPolicy === "low-memory-ios";
  const wakeLock = createWakeLock({
    supported: Boolean(capabilities.supportsWakeLock),
    isEnabled: () => keepScreenAwake,
    onError: (message) => setNotice(message),
  });
  async function enqueueFilesFromAutomation(
    files: File[] | FileList,
    options: AutomationEnqueueFilesOptions = {},
  ): Promise<AutomationEnqueueFilesResult> {
    const nextFiles = normalizeAutomationFiles(files);
    const shouldAcknowledge = options.acknowledgeMobileInferenceWarning === true;
    const pendingFiles = shouldAcknowledge ? [...pendingMobileInferenceFiles] : [];
    const acceptedFiles = [...pendingFiles, ...nextFiles];

    if (shouldAcknowledge) {
      pendingMobileInferenceFiles = [];
      mobileInferenceAcknowledgedForSession = true;
      closeMobileInferenceWarning();
    }

    const queued = acceptedFiles.length > 0
      ? await gateAndEnqueueFiles(acceptedFiles)
      : false;
    const warningShown = mobileInferenceWarningOpen;

    recordUserDiagnostics(globalThis, {
      type: "automation-files-enqueued",
      acceptedFileCount: acceptedFiles.length,
      acknowledgeMobileInferenceWarning: shouldAcknowledge,
      warningShown,
    });

    return {
      acceptedFileCount: acceptedFiles.length,
      queued,
      warningShown,
    };
  }

  async function resetStateFromAutomation(): Promise<{
    queueLength: number;
    resultCount: number;
  }> {
    await reset(false);
    const result = {
      queueLength: queue.length,
      resultCount: results.length,
    };
    recordUserDiagnostics(globalThis, {
      type: "automation-state-reset",
      queueLength: result.queueLength,
      resultCount: result.resultCount,
    });
    return result;
  }

  $: pipelineOverallProgress = progressState.overallProgress;
  $: pipelineStageProgress = progressState.stageProgress;
  $: pipelineStatusLabel = progressState.statusLabel;
  $: pipelineStatusNote = progressState.statusNote;
  $: pipelineExecutionProvider = progressState.executionProvider;
  $: pipelineFileLabel = progressState.fileLabel;
  $: pipelineFileName = progressState.fileName;
  $: aiModelStatusVisible = progressState.aiModelVisible;
  $: aiModelStatusMessage = progressState.aiModelMessage;
  $: aiModelStatusProgress = progressState.aiModelProgress;
  $: currentProcessingPath = progressState.currentProcessingPath;
  $: lastCompletedProcessingPath = progressState.lastCompletedProcessingPath;
  $: isDesktopLayout = layoutMode !== "compact";
  $: restrictUploadToSingleFile = processingProfile.memoryTier === "low";
  $: shouldRestrictInferenceBrowser =
    !isSupportedDesktopChromeBrowser(capabilities);
  $: workflowCards = selectWorkflowCards({
    mode: "idle",
    activeQueueId: currentQueueId,
    pendingIntent: null,
    queue,
    nextQueueId,
  });
  $: exportableQueueIds = new Set(
    selectExportableQueueIds({
      mode: "idle",
      activeQueueId: currentQueueId,
      pendingIntent: null,
      queue,
      nextQueueId,
    }),
  );
  $: queueUiState = deriveQueueUiState({
    queue,
    workflowState,
    processing,
    currentQueueId,
    exportableQueueIds,
    selectedQueueIds,
  });
  $: staleCount = queueUiState.staleCount;
  $: queuePendingCount = queueUiState.queuePendingCount;
  $: queueCompletedCount = queueUiState.queueCompletedCount;
  $: canPauseQueue = queueUiState.canPauseQueue;
  $: canResumeQueue = queueUiState.canResumeQueue;
  $: canCancelCurrent = queueUiState.canCancelCurrent;
  $: showPreservedGainMapNotice =
    !discardGainMap &&
    (currentProcessingPath === "preserved" ||
      lastCompletedProcessingPath === "preserved");
  $: queueControlVisibility = queueUiState.queueControlVisibility;
  $: failedQueueCount = queueUiState.failedQueueCount;
  $: hasShareCapability =
    typeof navigator !== "undefined" &&
    typeof navigator.canShare === "function";
  $: hasRotationStaleResults = results.some((result) => {
    if (getQueueItemStatus(result.queueId) !== QUEUE_ITEM_STATES.STALE) {
      return false;
    }
    return Number(result.rotation || 0) !== Number(rotation || 0);
  });
  $: showPipelineCompleteSummary = queueUiState.showPipelineCompleteSummary;
  $: showPipelineStatusCard =
    processing || latestPipelineEvent || showPipelineCompleteSummary;
  $: if (showStalePrompt && staleCount === 0) {
    showStalePrompt = false;
  }
  $: if (isDesktopLayout && adjustOpen) {
    adjustOpen = false;
  }
  $: activeCard =
    workflowCards.find((card) => card.queueId === activeQueueId) ??
    workflowCards[0] ??
    null;
  $: activeId = activeCard?.queueId ?? null;
  $: batch = summarizeBatch(workflowCards, processing);
  $: saveState = saveAction(workflowCards);
  $: queueItems = workflowCards.map((card) => {
    const description = describeItem(card, savedQueueIds, card.queueId === activeId);
    return {
      queueId: card.queueId,
      filename: card.filename,
      thumbUrl: card.previewUrl,
      ...description,
      status: listStatus(description, {
        boostStops: maxContentBoostStops,
        processingPath: resultPathFor(card.queueId),
      }),
    };
  });
  $: activeDescription = activeCard
    ? describeItem(activeCard, savedQueueIds, true)
    : null;
  $: activeResult = activeCard
    ? results.find((result) => result.queueId === activeCard.queueId) ?? null
    : null;
  $: if (viewerOpen && workflowCards.length === 0) {
    closeViewer();
  }
  $: if (viewerOpen && viewerIndex >= workflowCards.length && workflowCards.length > 0) {
    viewerIndex = workflowCards.length - 1;
  }
  $: if (!keepScreenAwake) {
    void releaseWakeLock();
  }
  $: if (resumeRequestedFromLaunch && canResumeQueue) {
    resumeRequestedFromLaunch = false;
    resumeQueue();
  }
  $: {
    const isProcessingBusy =
      workflowState === WORKFLOW_STATES.PROCESSING_ACTIVE ||
      workflowState === WORKFLOW_STATES.PROCESSING_PAUSING ||
      currentQueueId !== null;
    if (isProcessingBusy !== lastReportedProcessingBusy) {
      lastReportedProcessingBusy = isProcessingBusy;
      dispatch("processingbusychange", {
        busy: isProcessingBusy,
        workflowState,
      });
    }
  }
  $: {
    const badgeCount = queuePendingCount > 0 ? queuePendingCount : 0;
    if (badgeCount !== lastBadgeCount) {
      lastBadgeCount = badgeCount;
      if (badgeCount > 0) {
        void setQueueBadge(badgeCount);
      } else {
        void clearQueueBadge();
      }
    }
  }

  function snapshotProcessingPreferences() {
    return {
      backendPreference,
      gmnetCheckpointingPreference,
      maxContentBoostStops,
      quality,
      discardGainMap,
      stripExif,
      keepScreenAwake,
      rotation,
    };
  }

  function applyPreferencesToState(preferences = {}) {
    const normalized = normalizeProcessingPreferences(preferences);
    backendPreference = normalized.backendPreference;
    gmnetCheckpointingPreference = normalized.gmnetCheckpointingPreference;
    maxContentBoostStops = normalized.maxContentBoostStops;
    quality = normalized.quality;
    discardGainMap = normalized.discardGainMap;
    stripExif = normalized.stripExif;
    keepScreenAwake = normalized.keepScreenAwake;
    rotation = normalized.rotation;
  }

  function persistCurrentProcessingPreferences() {
    const normalized = saveProcessingPreferences(
      snapshotProcessingPreferences(),
    );
    applyPreferencesToState(normalized);
    return normalized;
  }

  function resolveForcedProviderFromPreference(preference = backendPreference) {
    const normalized = normalizeProcessingPreferences({
      ...DEFAULT_PROCESSING_PREFERENCES,
      backendPreference: preference,
    }).backendPreference;
    if (normalized === "auto") {
      return null;
    }
    return normalized;
  }

  function shouldShowWebGlBackendOption() {
    return !isChromiumRuntime(globalThis);
  }

  function resetProgressUi() {
    progressState = createPipelineProgressState();
    recentPipelineBreadcrumbs = [];
  }

  function applyDetectedProcessingPath(path, queueId) {
    if (queueId !== null && queueId !== undefined) {
      processingPathByQueueId = new Map(processingPathByQueueId).set(queueId, path);
      updateQueueItem(queueId, { processingPath: path });
    }
    if (backendRestartAwaitingPathDecision) {
      backendRestartAwaitingPathDecision = false;
      if (path === "generated") {
        backendRestartPending = true;
        abortActiveProcessing();
      }
    }
  }

  function updateProgressUi(event, queueId = null) {
    latestPipelineEvent = event;
    const phase = event?.phase;
    const fileIndex = Number(event?.fileIndex);
    const totalFiles = Number(event?.totalFiles);
    if (phase === "pipeline-start") {
      recentPipelineBreadcrumbs = [];
      lastRecordedPipelineBreadcrumbKey = null;
    }
    const update = reducePipelineProgress(progressState, event, {
      runtimeExecutionProvider,
      queueItemName: (index) => queue[index]?.name,
    });
    progressState = update.state;
    if (update.detectedPath) {
      applyDetectedProcessingPath(update.detectedPath, queueId);
    }
    if (phase === "pipeline-complete" || phase === "pipeline-error") {
      backendRestartAwaitingPathDecision = false;
    }

    if (queueId === null || queueId === undefined) {
      return;
    }
    persistPipelineDiagnosticsBreadcrumb(event);
    syncProcessingDiagnosticsSnapshot({
      currentQueueId: queueId,
      queueIndex: Number.isFinite(fileIndex) ? fileIndex : null,
      totalFiles: Number.isFinite(totalFiles) ? totalFiles : queue.length,
      currentStage: event?.stage || null,
      currentPhase: phase || null,
      currentSubstage:
        typeof event?.substage === "string" && event.substage ? event.substage : null,
      currentNote: String(event?.note || "") || null,
      currentElapsedMs: Number.isFinite(Number(event?.elapsedMs))
        ? Number(event.elapsedMs)
        : null,
      stageProgress:
        phase === "stage-progress" && Number.isFinite(Number(event?.stageProgress))
          ? Number(event.stageProgress)
          : null,
      pipelineId: typeof event?.pipelineId === "string" ? event.pipelineId : null,
      pipelineExecutionProvider:
        update.resolvedExecutionProvider ||
        progressState.executionProvider ||
        normalizeExecutionProvider(runtimeExecutionProvider),
      gmnetMemoryMode:
        typeof event?.gmnetMemoryMode === "string" ? event.gmnetMemoryMode : null,
      gmnetCheckpointTilesCompleted: event?.gmnetCheckpointTilesCompleted ?? null,
      gmnetCheckpointTilesTotal: event?.gmnetCheckpointTilesTotal ?? null,
      gmnetCheckpointResumed: event?.gmnetCheckpointResumed ?? null,
    });
    if (update.itemProgress !== undefined) {
      updateQueueItem(
        queueId,
        update.itemProgress
          ? { status: QUEUE_ITEM_STATES.PROCESSING, progress: update.itemProgress }
          : { progress: null },
      );
    }
  }

  function setNotice(message) {
    clearTimeout(noticeTimer);
    notice = message;
    if (message) {
      noticeTimer = setTimeout(() => {
        notice = null;
      }, 4000);
    }
  }

  function persistPipelineDiagnosticsBreadcrumb(event): void {
    const summary = buildPipelineBreadcrumbSummary(event);
    if (!summary.phase) {
      return;
    }
    const key = pipelineBreadcrumbKey(event, summary);
    if (key === lastRecordedPipelineBreadcrumbKey || !shouldRecordPipelineBreadcrumb(summary)) {
      return;
    }
    lastRecordedPipelineBreadcrumbKey = key;
    recentPipelineBreadcrumbs = [...recentPipelineBreadcrumbs, summary].slice(-5);
    recordPipelineDiagnostics(globalThis, buildPipelineBreadcrumbPayload(event, summary));
  }

  function buildProcessingDiagnosticsSnapshot(
    extra: Partial<DiagnosticsProcessingSnapshot> = {},
  ): DiagnosticsProcessingSnapshot {
    return buildProcessingSnapshotFromState(
      {
        currentQueueId,
        queueIds: queue.map((item) => item.id),
        latestPipelineEvent,
        pipelineExecutionProvider: progressState.executionProvider,
        gmnetCheckpointingMode: resolveCheckpointingForRun(
          gmnetCheckpointingPreference,
          globalThis,
        ),
        settingsVersion,
        rotation,
        inputFile: activeInputDiagnostics,
        documentHidden: typeof document === "undefined" ? null : document.hidden,
        lastPageHideAt,
        hadPendingAppUpdate: Boolean(
          pwaUpdateState?.pendingUntilIdle || pwaUpdateState?.updateAvailable,
        ),
        recentPipelineBreadcrumbs,
      },
      extra,
    );
  }

  function syncProcessingDiagnosticsSnapshot(
    extra: Partial<DiagnosticsProcessingSnapshot> = {},
  ): void {
    diagnosticsRecorder.updateProcessingSnapshot({
      processingSnapshot: buildProcessingDiagnosticsSnapshot(extra),
      processingActiveAtLastPersist:
        processing ||
        workflowState === WORKFLOW_STATES.PROCESSING_ACTIVE ||
        workflowState === WORKFLOW_STATES.PROCESSING_PAUSING,
    });
  }

  function buildCurrentDiagnosticsContext(extra = {}) {
    const offlineReadiness = buildOfflineReadinessDiagnosticsSnapshot(pwaUpdateState);
    return {
      ...buildProcessingDiagnosticsSnapshot(),
      queueLength: queue.length,
      resultCount: results.length,
      pipelineFileName: progressState.fileName || null,
      ...(offlineReadiness ? { offlineReadiness } : {}),
      ...extra,
    };
  }

  function openDiagnosticsReport(trigger = "manual", incident = null, extra = {}) {
    diagnosticsReport = buildMemoryDiagnosticsReport(trigger, {
      runtime: globalThis,
      recorder: diagnosticsRecorder,
      incident,
      context: buildCurrentDiagnosticsContext(extra),
    });
    diagnosticsReportText = serializeDiagnosticsReport(diagnosticsReport);
    diagnosticsReportOpen = true;
    recordUserDiagnostics(globalThis, {
      type: "diagnostics-report-opened",
      trigger,
      reportId: diagnosticsReport?.reportId || null,
    });
  }

  function dismissDiagnosticsReport() {
    diagnosticsReportOpen = false;
  }

  async function handleShareDiagnosticsReport() {
    if (!diagnosticsReport) {
      return;
    }
    await shareDiagnosticsReport(diagnosticsReport, globalThis);
    recordUserDiagnostics(globalThis, {
      type: "diagnostics-report-shared",
      reportId: diagnosticsReport.reportId,
    });
  }

  async function handleCopyDiagnosticsReport() {
    if (!diagnosticsReport) {
      return;
    }
    await copyDiagnosticsReport(diagnosticsReport, globalThis);
    recordUserDiagnostics(globalThis, {
      type: "diagnostics-report-copied",
      reportId: diagnosticsReport.reportId,
    });
  }

  function abortActiveProcessing() {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
  }

  function consumeLaunchIntent() {
    if (launchIntentConsumed) return;
    launchIntentConsumed = true;

    const action = String(launchIntent?.action || "").toLowerCase();

    if (action === "pick") {
      const picker = document.getElementById("add-files");
      if (picker && typeof picker.click === "function") {
        picker.click();
      }
    }

    if (action === "resume") {
      if (canResumeQueue) {
        resumeQueue();
      } else {
        resumeRequestedFromLaunch = true;
      }
    }
  }

  function openSettingsSurface() {
    adjustOpen = false;
    openSheet = "settings";
  }

  function openSaveSheet(scope = "all") {
    saveScope = scope;
    openSheet = "export";
  }

  function resultPathFor(queueId) {
    return (
      results.find((result) => result.queueId === queueId)?.processingPath ??
      "unknown"
    );
  }

  function selectItem(queueId) {
    activeQueueId = queueId;
  }

  function openAddPicker() {
    document.getElementById("add-files")?.click();
  }

  function retryItem(queueId) {
    if (requeueByIds(new Set([queueId]))) {
      startQueue();
    }
  }

  async function copyItemDetails(card) {
    const text = `${card.filename}: ${card.error || card.statusLabel}`;
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Copied");
    } catch {
      setNotice("Couldn't copy");
    }
  }

  function applyAdjustQuality(value) {
    quality = value;
    handleSettingChange();
  }

  function applyAdjustBoost(value) {
    maxContentBoostStops = clampMaxContentBoostStops(value);
    handleSettingChange();
  }

  function applyAdjustRotation(value) {
    rotation = ((Number(value) % 360) + 360) % 360;
    handleSettingChange();
  }

  function resetAdjustments() {
    quality = DEFAULT_QUALITY;
    maxContentBoostStops = DEFAULT_MAX_CONTENT_BOOST_STOPS;
    rotation = DEFAULT_ROTATION;
    handleSettingChange();
  }

  function applySettingChange(key, value) {
    if (key === "backendPreference") {
      applyBackendPreferenceChange(value);
      return;
    }
    if (key === "checkpointing") {
      handleGmnetCheckpointingPreferenceChange({ target: { value } });
      return;
    }
    if (key === "quality") quality = value;
    if (key === "stripExif") stripExif = value;
    if (key === "discardGainMap") discardGainMap = value;
    if (key === "keepScreenAwake") keepScreenAwake = value;
    handleSettingChange();
  }

  function closeSheet() {
    openSheet = "none";
  }

  function openViewer(index) {
    if (!Number.isInteger(index) || !workflowCards[index]) return;
    viewerIndex = index;
    viewerOpen = true;
  }

  function closeViewer() {
    viewerOpen = false;
    viewerIndex = -1;
  }

  function handleQueueSmartControl() {
    if (queueControlVisibility === "pause") {
      requestPauseQueue();
      return;
    }
    if (queueControlVisibility === "resume") {
      resumeQueue();
    }
  }

  function buildProcessingOptions(abortSignal, fileIndex, totalFiles, queueId) {
    const options = {
      maxContentBoost: convertStopsToMaxContentBoost(maxContentBoostStops),
      rotation,
      quality,
      discardGainMap,
      stripExif,
      gmnetModelVariant: "realworld",
      gmnetCheckpointing: resolveCheckpointingForRun(
        gmnetCheckpointingPreference,
        globalThis,
      ),
      abortSignal,
      fileIndex,
      totalFiles,
      processingRequestKey: `queue:${queueId}`,
      onProgress: (event) => updateProgressUi(event, queueId),
    };
    const forcedProvider = resolveForcedProviderFromPreference();
    if (forcedProvider) {
      options.forceExecutionProviders = [forcedProvider];
    }
    return options;
  }

  function createQueueItems(fileList) {
    return fileList.map((file) => ({
      id: nextQueueId++,
      file: null,
      name: file.name,
      status: QUEUE_ITEM_STATES.QUEUED,
      settingsVersion: settingsVersion,
      error: null,
      processingPath: "unknown",
      inputPreviewUrl: INPUT_PREVIEW_PLACEHOLDER_URL,
      outputPreviewUrl: null,
      result: null,
      progress: null,
    }));
  }

  async function storeQueueItemPreviewBlob(queueId, previewBlob) {
    await storeQueuePreviewBlob(queueId, previewBlob);
    const previewUrl = URL.createObjectURL(previewBlob);
    updateQueueItem(queueId, (item) => {
      revokePreviewUrl(item.inputPreviewUrl);
      return {
        ...item,
        inputPreviewUrl: previewUrl,
      };
    });
  }

  async function resolvePreviewTaskForFile(file) {
    try {
      return await createInputPreviewTask(file);
    } catch (previewError) {
      console.warn("[UI] Failed to create input preview:", previewError);
      const message = summarizePreviewError(previewError).slice(0, 200);
      const errorCategory = classifyPreviewError(previewError);
      recordRuntimeDiagnostics(globalThis, {
        type: "initial-input-preview-failed",
        trigger: "initial-input-preview",
        errorCategory,
        message,
      });
      return null;
    }
  }

  function scheduleDeferredPreview(queueId, previewTaskPromise) {
    void previewTaskPromise
      .then((previewBlob) => storeQueueItemPreviewBlob(queueId, previewBlob))
      .catch((previewError) => {
        const message = summarizePreviewError(previewError).slice(0, 200);
        const errorCategory = classifyPreviewError(previewError);
        const failureKey = `${errorCategory}:${message}`;
        if (!deferredPreviewFailureKeys.has(failureKey)) {
          deferredPreviewFailureKeys.add(failureKey);
          console.warn("[UI] Failed to finish deferred input preview:", previewError);
        }
        recordRuntimeDiagnostics(globalThis, {
          type: "deferred-input-preview-failed",
          queueId,
          trigger: "deferred-input-preview",
          errorCategory,
          message,
        });
      });
  }

  async function assignInitialPreviewForQueueItem(queueItem, previewTask) {
    if (!previewTask) {
      queueItem.inputPreviewUrl = INPUT_PREVIEW_PLACEHOLDER_URL;
      return;
    }

    if (previewTask.status === "ready") {
      await storeQueuePreviewBlob(queueItem.id, previewTask.blob);
      queueItem.inputPreviewUrl = URL.createObjectURL(previewTask.blob);
      return;
    }

    queueItem.inputPreviewUrl = INPUT_PREVIEW_PLACEHOLDER_URL;
    scheduleDeferredPreview(queueItem.id, previewTask.promise);
  }

  async function ensureStorageCapacity(requiredBytes) {
    const decision = await shouldPauseForStorageWrite(requiredBytes);
    if (!decision?.pause) {
      return true;
    }

    processing = false;
    pauseRequested = true;
    workflowState = WORKFLOW_STATES.PROCESSING_PAUSED;
    setNotice(
      "Storage is too full to continue. Export or remove results before resuming.",
    );
    return false;
  }

  async function persistFileBackedQueueItem(file) {
    if (!(await ensureStorageCapacity(file?.size || 0))) {
      return null;
    }

    const queueItem = createQueueItems([file])[0];
    await storeQueueInputFile(queueItem.id, file);
    const previewTask = await resolvePreviewTaskForFile(file);
    await assignInitialPreviewForQueueItem(queueItem, previewTask);
    return queueItem;
  }

  async function persistQueueStateSnapshot() {
    try {
      const hasPending = queue.some(
        (item) =>
          item.status === QUEUE_ITEM_STATES.QUEUED ||
          item.status === QUEUE_ITEM_STATES.PROCESSING,
      );
      if (
        queue.length === 0 ||
        (!hasPending && workflowState === WORKFLOW_STATES.PROCESSING_DONE)
      ) {
        await clearQueueState();
        return;
      }

      await storeQueueState({
        workflowState,
        settingsVersion,
        launchSource,
        hasPending,
        queue: queue.map((item) => ({
          id: item.id,
          name: item.name,
          status: item.status,
          settingsVersion: item.settingsVersion,
          error: item.error || null,
          processingPath: normalizeProcessingPath(item.processingPath),
        })),
        updatedAt: Date.now(),
      });
    } catch (e) {
      console.warn("[UI] Failed to persist queue state:", e);
    }
  }

  function schedulePersistQueueState(options = {}) {
    if (options?.urgent) {
      void persistQueueStateSnapshot();
      return;
    }
    if (persistTaskPending) {
      return;
    }
    persistTaskPending = true;
    void queueNonUrgentTask(async () => {
      persistTaskPending = false;
      await persistQueueStateSnapshot();
    });
  }

  function setWorkflow(eventType) {
    workflowState = transitionWorkflow(workflowState, { type: eventType });
    schedulePersistQueueState();
  }

  function buildQueueRunnerSnapshot() {
    return {
      ...queueRunnerState,
      mode: mapLegacyWorkflowStateToMode(workflowState),
      activeQueueId: currentQueueId,
      queue,
      nextQueueId,
    };
  }

  function dispatchQueueRunner(action) {
    queueRunnerState = reduceWorkflowState(buildQueueRunnerSnapshot(), action);
    return queueRunnerState;
  }

  function createQueueLaunchToken(queueId) {
    return `${queueId}:${Date.now()}:${Math.random().toString(16).slice(2)}`;
  }

  function acquireQueueLaunchLease(queueId, launchToken) {
    const acquisition = activeQueueLaunchLeases.acquire(queueId, launchToken);
    if (!acquisition.acquired) {
      recordQueueDiagnostics(globalThis, {
        type: "duplicate-processing-launch-blocked",
        queueId,
        launchToken,
        existingLaunchToken: acquisition.existingLaunchToken,
        reason: "lease-already-held",
      });
      return false;
    }
    return true;
  }

  function releaseQueueLaunchLease(queueId, launchToken) {
    activeQueueLaunchLeases.release(queueId, launchToken);
  }

  function updateQueueItem(queueId, changes) {
    queue = queue.map((item) =>
      item.id === queueId
        ? {
            ...item,
            ...(typeof changes === "function" ? changes(item) : changes),
          }
        : item,
    );
    schedulePersistQueueState();
  }

  function getQueueItemStatus(queueId) {
    return (
      queue.find((item) => item.id === queueId)?.status ||
      QUEUE_ITEM_STATES.COMPLETED
    );
  }

  function upsertResult(
    queueItem,
    blobSize,
    appliedSettingsVersion,
    appliedRotation,
    processingPath = "unknown",
  ) {
    const resultRecord = {
      originalName: queueItem.name,
      size: blobSize,
      index: queueItem.id,
      queueId: queueItem.id,
      settingsVersion: appliedSettingsVersion,
      rotation: appliedRotation,
      processingPath,
    };

    const existingIndex = results.findIndex(
      (result) => result.queueId === queueItem.id,
    );
    const nextSelection = new Set(selectedQueueIds);
    if (existingIndex >= 0) {
      results = results.map((result, index) =>
        index === existingIndex ? resultRecord : result,
      );
      nextSelection.add(queueItem.id);
    } else {
      results = [...results, resultRecord];
      nextSelection.add(queueItem.id);
    }
    selectedQueueIds = nextSelection;
  }

  async function storeQueueItemOutputPreviewBlob(queueId, previewBlob) {
    await storeQueueOutputPreviewBlob(queueId, previewBlob);
    const previewUrl = URL.createObjectURL(previewBlob);
    updateQueueItem(queueId, (item) => {
      revokePreviewUrl(item.outputPreviewUrl);
      return {
        ...item,
        outputPreviewUrl: previewUrl,
        result: item.result
          ? {
              ...item.result,
              previewUrl,
            }
          : item.result,
      };
    });
    recordStorageDiagnostics(globalThis, {
      type: "output-preview-persisted",
      queueId,
      previewBytes: previewBlob.size,
      trigger: "processing-complete",
    });
  }

  async function persistOutputForQueueItem(
    queueItem,
    blob,
    appliedSettingsVersion,
    appliedRotation,
    processingPath = "unknown",
  ) {
    if (!(await ensureStorageCapacity(blob?.size || 0))) {
      throw new Error(
        "Storage is too full to continue. Export or remove results before resuming.",
      );
    }

    await storeQueueOutputBlob(queueItem.id, blob);
    recordStorageDiagnostics(globalThis, {
      type: "output-artifact-persisted",
      queueId: queueItem.id,
      artifactBytes: blob.size,
      trigger: "processing-complete",
    });
    if (shouldAggressivelyReleaseQueueArtifacts) {
      recordStorageDiagnostics(globalThis, {
        type: "queue-artifact-spilled-to-storage",
        queueId: queueItem.id,
        artifactKind: "output",
        artifactBytes: blob.size,
        retentionPolicy: queueArtifactRetentionPolicy,
        trigger: "processing-complete",
      });
      recordStorageDiagnostics(globalThis, {
        type: "queue-artifact-memory-release",
        queueId: queueItem.id,
        artifactKind: "output",
        artifactBytes: blob.size,
        retentionPolicy: queueArtifactRetentionPolicy,
        trigger: "processing-complete",
      });
    }
    let previewBlob;
    try {
      previewBlob = await createPreviewBlobFromImageBlob(blob);
    } catch (previewError) {
      console.warn("[UI] Failed to create output preview:", previewError);
      previewBlob = createUnavailablePreviewBlob();
    }
    await storeQueueItemOutputPreviewBlob(queueItem.id, previewBlob);
    upsertResult(
      queueItem,
      blob.size,
      appliedSettingsVersion,
      appliedRotation,
      processingPath,
    );
    updateQueueItem(queueItem.id, {
      result: {
        size: blob.size,
        persisted: true,
        previewUrl: queue.find((item) => item.id === queueItem.id)?.outputPreviewUrl ?? null,
      },
      progress: null,
    });
  }

  function startQueue() {
    const queueRunnerSnapshot = buildQueueRunnerSnapshot();
    recordQueueDiagnostics(globalThis, {
      type: "start-requested",
      queueLength: queue.length,
      runnerState: queueRunnerSnapshot.runnerState,
      currentQueueId,
      reason: "start-queue",
    });
    if (queueLoopActive) {
      dispatchQueueRunner({ type: "QUEUE_RESTART_REQUESTED" });
      recordQueueDiagnostics(globalThis, {
        type: "start-suppressed",
        queueLength: queue.length,
        runnerState: queueRunnerSnapshot.runnerState,
        currentQueueId,
        reason: "loop-active",
      });
      return;
    }
    if (selectShouldSuppressQueueStart(queueRunnerSnapshot)) {
      dispatchQueueRunner({ type: "QUEUE_RESTART_REQUESTED" });
      recordQueueDiagnostics(globalThis, {
        type: "start-suppressed",
        queueLength: queue.length,
        runnerState: queueRunnerSnapshot.runnerState,
        currentQueueId,
        reason: "runner-not-idle",
      });
      return;
    }
    dispatchQueueRunner({ type: "QUEUE_START_REQUESTED" });

    if (workflowState === WORKFLOW_STATES.EMPTY) {
      setWorkflow(WORKFLOW_EVENTS.FILES_ADDED);
    }

    if (
      workflowState === WORKFLOW_STATES.QUEUE_READY ||
      workflowState === WORKFLOW_STATES.PROCESSING_DONE ||
      workflowState === WORKFLOW_STATES.ERROR_RECOVERABLE
    ) {
      setWorkflow(WORKFLOW_EVENTS.AUTO_START);
    }

    if (workflowState === WORKFLOW_STATES.PROCESSING_PAUSED) return;

    processing = true;
    if (!queueLoopActive) {
      void runQueue();
    }
  }

  async function acquireWakeLockIfNeeded() {
    await wakeLock.acquire();
  }

  async function releaseWakeLock() {
    await wakeLock.release();
  }

  async function runQueue() {
    if (queueLoopActive) return;
    queueLoopActive = true;
    let queueLockAcquired = false;
    let restartAfterLoop = false;

    try {
      queueLockAcquired = await acquireProcessingLock();
      if (!queueLockAcquired) {
        processing = false;
        pauseRequested = false;
        setNotice(
          "Processing is already active in another tab. Return to that tab or pause it first.",
        );
        return;
      }

      await acquireWakeLockIfNeeded();

      while (true) {
        if (pauseRequested && currentQueueId === null) {
          setWorkflow(WORKFLOW_EVENTS.CURRENT_FILE_SETTLED);
          processing = false;
          await releaseWakeLock();
          break;
        }

        const queueRunnerSnapshot = buildQueueRunnerSnapshot();
        const nextItem = selectNextClaimableQueueItem(queueRunnerSnapshot);
        if (!nextItem) {
          processing = false;
          pauseRequested = false;
          const completedItemCount = queue.filter(
            (item) =>
              item.status === QUEUE_ITEM_STATES.COMPLETED ||
              item.status === QUEUE_ITEM_STATES.STALE,
          ).length;

          if (completedItemCount > 0) {
            setWorkflow(WORKFLOW_EVENTS.QUEUE_DRAINED);
          } else {
            workflowState = WORKFLOW_STATES.ERROR_RECOVERABLE;
          }

          if (launchSource === "share-target" && results.length > 0) {
            openSaveSheet("all");
          }

          await releaseWakeLock();
          await persistQueueStateSnapshot();
          break;
        }

        const launchToken = createQueueLaunchToken(nextItem.id);
        const claimedState = dispatchQueueRunner({
          type: "QUEUE_ITEM_CLAIMED",
          queueId: nextItem.id,
          launchToken,
        });
        if (claimedState.claimedQueueId !== nextItem.id) {
          recordQueueDiagnostics(globalThis, {
            type: "start-suppressed",
            queueId: nextItem.id,
            queueLength: queue.length,
            runnerState: claimedState.runnerState,
            reason: "claim-rejected",
          });
          continue;
        }
        recordQueueDiagnostics(globalThis, {
          type: "item-claimed",
          queueId: nextItem.id,
          queueLength: queue.length,
          launchToken,
          runnerState: claimedState.runnerState,
        });

        currentQueueId = nextItem.id;
        cancelCurrentRequested = false;
        latestPipelineEvent = null;
        lastRecordedPipelineBreadcrumbKey = null;
        activeInputDiagnostics = null;
        resetProgressUi();
        error = null;
        processing = true;
        processingPathByQueueId = new Map(processingPathByQueueId).set(
          nextItem.id,
          "unknown",
        );

        const controller = new AbortController();
        activeAbortController = controller;
        const activeSettingsVersion = settingsVersion;
        const activeRotation = rotation;
        const queueIndex = queue.findIndex((item) => item.id === nextItem.id);
        updateQueueItem(nextItem.id, {
          status: QUEUE_ITEM_STATES.PROCESSING,
          settingsVersion: activeSettingsVersion,
          error: null,
        });

        try {
          const activeInput = await getQueueInputFile(nextItem.id);
          if (!activeInput) {
            throw new Error("Queued input is unavailable in storage.");
          }
          activeInputDiagnostics = buildInputDiagnosticsSummary(activeInput);
          diagnosticsRecorder.markProcessingActive({
            processingSnapshot: buildProcessingDiagnosticsSnapshot({
              currentQueueId: nextItem.id,
              queueIndex,
              totalFiles: queue.length,
              currentStage: latestPipelineEvent?.stage || "queued",
              currentPhase: "queue-item-processing-started",
              inputFile: activeInputDiagnostics,
              settingsVersion: activeSettingsVersion,
              rotation: activeRotation,
            }),
          });
          recordQueueDiagnostics(globalThis, {
            type: "item-processing-started",
            queueId: nextItem.id,
            queueLength: queue.length,
            launchToken,
          });

          if (!acquireQueueLaunchLease(nextItem.id, launchToken)) {
            updateQueueItem(nextItem.id, {
              status: QUEUE_ITEM_STATES.QUEUED,
              progress: null,
            });
            dispatchQueueRunner({ type: "QUEUE_RESTART_REQUESTED" });
            dispatchQueueRunner({
              type: "QUEUE_ITEM_SETTLED",
              queueId: nextItem.id,
              launchToken,
            });
            currentQueueId = null;
            continue;
          }

          dispatchQueueRunner({
            type: "QUEUE_LAUNCH_CONFIRMED",
            queueId: nextItem.id,
            launchToken,
          });
          recordQueueDiagnostics(globalThis, {
            type: "launch-confirmed",
            queueId: nextItem.id,
            launchToken,
            currentQueueId,
            processingPath: processingPathByQueueId.get(nextItem.id) || null,
          });

          const processingInvocation = activeQueueProcessTasks.run(
            nextItem.id,
            launchToken,
            () =>
              runtime.process(
                activeInput,
                buildProcessingOptions(
                  controller.signal,
                  queueIndex,
                  queue.length,
                  nextItem.id,
                ),
              ),
          );
          if (processingInvocation.status === "blocked") {
            recordQueueDiagnostics(globalThis, {
              type: "duplicate-processing-launch-blocked",
              queueId: nextItem.id,
              launchToken,
              existingLaunchToken: processingInvocation.existingLaunchToken,
              reason: "process-task-already-running",
            });
            continue;
          }
          const blob = await processingInvocation.promise;

          if (controller.signal.aborted) {
            return;
          }

          const itemProcessingPath = normalizeProcessingPath(
            processingPathByQueueId.get(nextItem.id) || progressState.currentProcessingPath,
          );
          await persistOutputForQueueItem(
            nextItem,
            blob,
            activeSettingsVersion,
            activeRotation,
            itemProcessingPath,
          );
          const completedWithStaleSettings = activeSettingsVersion !== settingsVersion;
          updateQueueItem(nextItem.id, {
            status: completedWithStaleSettings
              ? QUEUE_ITEM_STATES.STALE
              : QUEUE_ITEM_STATES.COMPLETED,
            settingsVersion: activeSettingsVersion,
            error: null,
            processingPath: itemProcessingPath,
          });
          if (completedWithStaleSettings) {
            showStalePrompt = true;
          }
          diagnosticsRecorder.markProcessingComplete({
            processingSnapshot: buildProcessingDiagnosticsSnapshot({
              currentQueueId: nextItem.id,
              queueIndex,
              totalFiles: queue.length,
              currentStage: "complete",
              currentPhase: "pipeline-complete",
              stageProgress: 100,
              settingsVersion: activeSettingsVersion,
              rotation: activeRotation,
            }),
          });
          recordQueueDiagnostics(globalThis, {
            type: "item-processing-complete",
            queueId: nextItem.id,
            outputBytes: blob.size,
            processingPath: itemProcessingPath,
            appliedSettingsVersion: activeSettingsVersion,
            appliedRotation: activeRotation,
          });
        } catch (e) {
          if (e?.name === "AbortError") {
            if (cancelCurrentRequested) {
              updateQueueItem(nextItem.id, {
                status: QUEUE_ITEM_STATES.CANCELLED,
                error: "Cancelled by user",
              });
              processing = false;
              pauseRequested = false;
              setWorkflow(WORKFLOW_EVENTS.CANCEL_CURRENT);
              await releaseWakeLock();
              break;
            }
            if (backendRestartPending) {
              backendRestartPending = false;
              updateQueueItem(nextItem.id, {
                status: QUEUE_ITEM_STATES.QUEUED,
                error: null,
              });
              continue;
            }
            return;
          }

          console.error("[UI] Error processing queue item:", e);
          error = e.message || "Processing failed";
          const incident = classifyMemoryIssue(e);
          recordQueueDiagnostics(globalThis, {
            type: "item-processing-failed",
            queueId: nextItem.id,
            message: error,
            memoryIssueKind: incident.memoryIssueKind,
            confidence: incident.confidence,
          });
          updateQueueItem(nextItem.id, {
            status: QUEUE_ITEM_STATES.FAILED,
            error: error,
          });
          setWorkflow(WORKFLOW_EVENTS.FILE_FAILED);
        } finally {
          restartAfterLoop = restartAfterLoop || queueRunnerState.restartRequested;
          releaseQueueLaunchLease(nextItem.id, launchToken);
          dispatchQueueRunner({
            type: "QUEUE_ITEM_SETTLED",
            queueId: nextItem.id,
            launchToken,
          });
          recordQueueDiagnostics(globalThis, {
            type: "item-settled",
            queueId: nextItem.id,
            queueLength: queue.length,
            launchToken,
          });
          if (activeAbortController === controller) {
            activeAbortController = null;
          }
          currentQueueId = null;
        }

        if (pauseRequested) {
          setWorkflow(WORKFLOW_EVENTS.CURRENT_FILE_SETTLED);
          processing = false;
          await releaseWakeLock();
          break;
        }
      }
    } finally {
      if (queueLockAcquired) {
        await releaseProcessingLock();
      }
      queueLoopActive = false;
      if (restartAfterLoop || queueRunnerState.restartRequested) {
        queueRunnerState = {
          ...queueRunnerState,
          restartRequested: false,
        };
        if (queue.some((item) => item.status === QUEUE_ITEM_STATES.QUEUED)) {
          startQueue();
        }
      }
    }
  }

  async function initializeQueueFromFiles(initialFiles) {
    const normalizedFiles = Array.from(initialFiles || []).filter(
      (file) => file instanceof File,
    );
    const filesForIntake = restrictUploadToSingleFile
      ? normalizedFiles.slice(0, 1)
      : normalizedFiles;
    if (filesForIntake.length === 0) {
      workflowState = WORKFLOW_STATES.EMPTY;
      return;
    }

    const persistedItems = (
      await Promise.all(
        filesForIntake.map((file) => persistFileBackedQueueItem(file)),
      )
    ).filter(Boolean);
    if (persistedItems.length === 0) {
      return;
    }

    queue = persistedItems;
    files = [];
    setWorkflow(WORKFLOW_EVENTS.FILES_ADDED);
    startQueue();
  }

  async function initializeQueueFromPersistedState(rawSnapshot) {
    const snapshot = normalizePersistedQueueState(rawSnapshot);
    if (!snapshot) {
      return false;
    }

    const restored = await restoreQueueFromSnapshot(snapshot, {
      getQueueInputFile,
      getQueuePreviewBlob,
      getQueueOutputPreviewBlob,
      storeQueuePreviewBlob,
      resolvePreviewTask: resolvePreviewTaskForFile,
      createObjectUrl: (blob) => URL.createObjectURL(blob),
      rotation,
    });
    if (restored.queue.length === 0) {
      await clearQueueState();
      return false;
    }

    queue = restored.queue;
    results = restored.results;
    selectedQueueIds = new Set(
      restored.results.map((result) => result.queueId),
    );
    nextQueueId = restored.queue.reduce(
      (maxId, item) => Math.max(maxId, item.id + 1),
      0,
    );
    settingsVersion = Math.max(snapshot.settingsVersion, settingsVersion);
    workflowState = inferWorkflowStateFromQueue(restored.queue);
    queueRestoreNotice = summarizeQueueRestore(
      restored.resumedCount,
      restored.missingCount,
    );
    restored.deferredPreviews.forEach((previewTask) => {
      scheduleDeferredPreview(previewTask.queueId, previewTask.promise);
    });

    if (restored.resumedCount > 0) {
      startQueue();
    } else {
      schedulePersistQueueState({ urgent: true });
    }

    return true;
  }

  function markCompletedOutputsStale() {
    let changed = false;
    queue = queue.map((item) => {
      if (item.status === QUEUE_ITEM_STATES.COMPLETED) {
        changed = true;
        return { ...item, status: QUEUE_ITEM_STATES.STALE };
      }
      return item;
    });
    if (changed) {
      showStalePrompt = true;
      schedulePersistQueueState();
    }
  }

  function markGeneratedOutputsStale() {
    let changed = false;
    queue = queue.map((item) => {
      if (
        item.status === QUEUE_ITEM_STATES.COMPLETED &&
        normalizeProcessingPath(item.processingPath) === "generated"
      ) {
        changed = true;
        return { ...item, status: QUEUE_ITEM_STATES.STALE };
      }
      return item;
    });
    if (changed) {
      showStalePrompt = true;
      schedulePersistQueueState();
    }
    return changed;
  }

  function handleSettingChange() {
    settingsVersion += 1;
    markCompletedOutputsStale();
    persistCurrentProcessingPreferences();
    recordUserDiagnostics(globalThis, {
      type: "settings-changed",
      context: snapshotProcessingPreferences(),
    });
  }

  function applyBackendPreferenceChange(nextPreference) {
    const normalizedPreference = normalizeProcessingPreferences({
      ...snapshotProcessingPreferences(),
      backendPreference: nextPreference,
    }).backendPreference;
    if (normalizedPreference === backendPreference) {
      return;
    }
    backendPreference = normalizedPreference;
    persistCurrentProcessingPreferences();
    settingsVersion += 1;
    markGeneratedOutputsStale();

    if (!processing || currentQueueId === null) {
      backendRestartPending = false;
      backendRestartAwaitingPathDecision = false;
      return;
    }

    if (progressState.currentProcessingPath === "generated") {
      backendRestartPending = true;
      backendRestartAwaitingPathDecision = false;
      abortActiveProcessing();
      return;
    }
    if (progressState.currentProcessingPath === "unknown") {
      backendRestartAwaitingPathDecision = true;
      return;
    }
    backendRestartPending = false;
    backendRestartAwaitingPathDecision = false;
  }

  function handleBackendPreferenceChange(event) {
    applyBackendPreferenceChange(event?.target?.value);
  }

  function handleGmnetCheckpointingPreferenceChange(event) {
    const normalizedPreference = normalizeProcessingPreferences({
      ...snapshotProcessingPreferences(),
      gmnetCheckpointingPreference: event?.target?.value,
    }).gmnetCheckpointingPreference;
    if (normalizedPreference === gmnetCheckpointingPreference) {
      return;
    }
    gmnetCheckpointingPreference = normalizedPreference;
    handleSettingChange();
  }

  function rotate(degrees) {
    rotation = (rotation + degrees + 360) % 360;
    handleSettingChange();
  }

  function requestPauseQueue() {
    if (!processing) return;
    pauseRequested = true;
    setWorkflow(WORKFLOW_EVENTS.PAUSE_REQUESTED);
    recordUserDiagnostics(globalThis, {
      type: "processing-paused",
      context: buildCurrentDiagnosticsContext(),
    });
  }

  function resumeQueue() {
    pauseRequested = false;
    cancelCurrentRequested = false;
    setWorkflow(WORKFLOW_EVENTS.RESUME_REQUESTED);
    processing = true;
    startQueue();
    recordUserDiagnostics(globalThis, {
      type: "processing-resumed",
      context: buildCurrentDiagnosticsContext(),
    });
  }

  function cancelCurrent() {
    if (!canCancelCurrent) return;
    cancelCurrentRequested = true;
    abortActiveProcessing();
    closeSheet();
    recordUserDiagnostics(globalThis, {
      type: "processing-cancelled",
      severity: "warning",
      context: buildCurrentDiagnosticsContext(),
    });
  }

  function selectedStaleQueueIds() {
    const ids = new Set();
    selectedQueueIds.forEach((queueId) => {
      if (getQueueItemStatus(queueId) === QUEUE_ITEM_STATES.STALE) {
        ids.add(queueId);
      }
    });
    return ids;
  }

  function allStaleQueueIds() {
    return new Set(
      queue
        .filter((item) => item.status === QUEUE_ITEM_STATES.STALE)
        .map((item) => item.id),
    );
  }

  function requeueByIds(queueIds) {
    if (!queueIds || queueIds.size === 0) return false;
    let changed = false;

    queue = queue.map((item) => {
      if (
        queueIds.has(item.id) &&
        (item.status === QUEUE_ITEM_STATES.STALE ||
          item.status === QUEUE_ITEM_STATES.CANCELLED ||
          item.status === QUEUE_ITEM_STATES.FAILED)
      ) {
        changed = true;
        return {
          ...item,
          status: QUEUE_ITEM_STATES.QUEUED,
          error: null,
          processingPath: "unknown",
        };
      }
      return item;
    });

    if (changed) {
      if (
        workflowState === WORKFLOW_STATES.PROCESSING_DONE ||
        workflowState === WORKFLOW_STATES.ERROR_RECOVERABLE
      ) {
        setWorkflow(WORKFLOW_EVENTS.FILES_ADDED);
      }
      schedulePersistQueueState();
    }
    return changed;
  }

  function reprocessSelectedStale() {
    const staleIds = selectedStaleQueueIds();
    const targetIds = staleIds.size > 0 ? staleIds : allStaleQueueIds();
    if (requeueByIds(targetIds)) {
      showStalePrompt = staleCount > targetIds.size;
      closeSheet();
      startQueue();
    }
  }

  function retryFailedQueueItems() {
    const failedIds = new Set(
      queue
        .filter((item) => item.status === QUEUE_ITEM_STATES.FAILED)
        .map((item) => item.id),
    );
    if (requeueByIds(failedIds)) {
      closeSheet();
      startQueue();
    }
  }

  async function enqueueFiles(fileList) {
    const newFiles = Array.from(fileList || []).filter(
      (file) => file instanceof File,
    );
    const filesForIntake = restrictUploadToSingleFile
      ? newFiles.slice(0, 1)
      : newFiles;
    if (filesForIntake.length === 0) return false;

    const addedItems = (
      await Promise.all(filesForIntake.map((file) => persistFileBackedQueueItem(file)))
    ).filter(Boolean);
    if (addedItems.length === 0) {
      return false;
    }

    queue = [...queue, ...addedItems];
    files = [];
    recordUserDiagnostics(globalThis, {
      type: "files-added",
      fileCount: addedItems.length,
      queueLength: queue.length,
    });

    if (
      workflowState === WORKFLOW_STATES.EMPTY ||
      workflowState === WORKFLOW_STATES.PROCESSING_DONE ||
      workflowState === WORKFLOW_STATES.ERROR_RECOVERABLE
    ) {
      setWorkflow(WORKFLOW_EVENTS.FILES_ADDED);
    }

    schedulePersistQueueState();
    if (workflowState !== WORKFLOW_STATES.PROCESSING_PAUSED) {
      startQueue();
    }

    return true;
  }

  function closeMobileInferenceWarning() {
    mobileInferenceWarningOpen = false;
    mobileInferenceChallengeValue = "";
  }

  function cancelMobileInferenceWarning() {
    pendingMobileInferenceFiles = [];
    closeMobileInferenceWarning();
  }

  async function proceedWithMobileInferenceWarning() {
    if (!isMobileInferenceAcknowledgementValid(mobileInferenceChallengeValue)) {
      return;
    }
    const pendingFiles = pendingMobileInferenceFiles;
    pendingMobileInferenceFiles = [];
    mobileInferenceAcknowledgedForSession = true;
    closeMobileInferenceWarning();
    await enqueueFiles(pendingFiles);
  }

  async function classifyInputProcessingPathForGate(file) {
    const headerProbeClassification =
      await probeInputProcessingPathFromHeaders(file);
    if (headerProbeClassification !== "unknown") {
      return headerProbeClassification;
    }
    return classifyInputProcessingPath(file);
  }

  async function gateAndEnqueueFiles(fileList) {
    const newFiles = Array.from(fileList || []).filter(
      (file) => file instanceof File,
    );
    if (newFiles.length === 0) return false;

    if (!shouldRestrictInferenceBrowser || mobileInferenceAcknowledgedForSession) {
      return enqueueFiles(newFiles);
    }

    const classifications = await Promise.all(
      newFiles.map((file) => classifyInputProcessingPathForGate(file)),
    );
    const safeFiles = [];
    const unsafeFiles = [];

    classifications.forEach((classification, index) => {
      const file = newFiles[index];
      if (classification === "preserved") {
        safeFiles.push(file);
      } else {
        unsafeFiles.push(file);
      }
    });

    if (safeFiles.length > 0) {
      await enqueueFiles(safeFiles);
    }

    if (unsafeFiles.length > 0) {
      pendingMobileInferenceFiles = [
        ...pendingMobileInferenceFiles,
        ...unsafeFiles,
      ];
      mobileInferenceWarningOpen = true;
      mobileInferenceChallengeValue = "";
    }

    return safeFiles.length > 0 || unsafeFiles.length > 0;
  }

  async function handleAddFiles(event) {
    recordUserDiagnostics(globalThis, {
      type: "file-picker-opened",
      fileCount: event?.target?.files?.length || 0,
    });
    await gateAndEnqueueFiles(event?.target?.files);
    if (event?.target) {
      event.target.value = "";
    }
  }

  async function handleDropZoneFiles(event) {
    recordUserDiagnostics(globalThis, {
      type: "files-dropped",
      fileCount: Array.isArray(event?.detail) ? event.detail.length : 0,
    });
    await gateAndEnqueueFiles(event?.detail);
  }

  function toggleSelection(queueId) {
    if (!exportableQueueIds.has(queueId)) {
      return;
    }
    if (selectedQueueIds.has(queueId)) {
      selectedQueueIds.delete(queueId);
    } else {
      selectedQueueIds.add(queueId);
    }
    selectedQueueIds = selectedQueueIds;
  }

  function selectAll() {
    exportableQueueIds.forEach((queueId) => selectedQueueIds.add(queueId));
    selectedQueueIds = selectedQueueIds;
  }

  function deselectAll() {
    selectedQueueIds.clear();
    selectedQueueIds = selectedQueueIds;
  }

  function saveTargetIds() {
    return new Set(
      saveScope === "this" && activeCard ? [activeCard.queueId] : saveState.queueIds,
    );
  }

  function markSaved(queueIds) {
    queueIds.forEach((queueId) => savedQueueIds.add(queueId));
    savedQueueIds = savedQueueIds;
  }

  async function downloadSelected(asZip = false) {
    selectedQueueIds = saveTargetIds();
    if (await resultExporter.download(results, selectedQueueIds, asZip)) {
      markSaved(selectedQueueIds);
      closeSheet();
    }
  }

  async function shareSelected() {
    selectedQueueIds = saveTargetIds();
    if (await resultExporter.share(results, selectedQueueIds)) {
      markSaved(selectedQueueIds);
      closeSheet();
    }
  }

  function clearResultsState() {
    releaseResultUrls(results);
    results = [];
    closeViewer();
    selectedQueueIds = new Set();
    latestPipelineEvent = null;
    processingPathByQueueId = new Map();
    resetProgressUi();
  }

  async function reset(requireConfirm = true) {
    if (typeof requireConfirm === "object") {
      requireConfirm = true;
    }
    if (
      requireConfirm &&
      typeof window !== "undefined" &&
      typeof window.confirm === "function" &&
      !window.confirm("Discard all files and results?")
    ) {
      return;
    }

    processingRunId += 1;
    abortActiveProcessing();
    await releaseWakeLock();

    clearResultsState();
    files = [];
    queue = [];
    nextQueueId = 0;
    pauseRequested = false;
    cancelCurrentRequested = false;
    currentQueueId = null;
    workflowState = WORKFLOW_STATES.EMPTY;
    settingsVersion = 1;
    showStalePrompt = false;
    staleCount = 0;

    rotation = 0;
    maxContentBoostStops = DEFAULT_MAX_CONTENT_BOOST_STOPS;
    quality = 0.95;
    discardGainMap = false;
    stripExif = false;
    keepScreenAwake = true;

    notice = null;
    error = null;
    openSheet = "none";
    activeQueueId = null;
    adjustOpen = false;
    dividerPosition = 50;
    savedQueueIds = new Set();

    diagnosticsRecorder.clearActiveSession();
    await clearQueueState();
    await clearSessionQueuePayloads();
    dispatch("reset");
  }

  function removeImage(queueId) {
    const removed = results.find((result) => result.queueId === queueId);
    const cardIndex = workflowCards.findIndex((card) => card.queueId === queueId);
    if (queueId === activeId) {
      const neighbour = workflowCards[cardIndex + 1] ?? workflowCards[cardIndex - 1];
      activeQueueId = neighbour?.queueId ?? null;
    }
    savedQueueIds.delete(queueId);
    if (removed?.url) URL.revokeObjectURL(removed.url);

    if (viewerOpen) {
      if (workflowCards.length <= 1) {
        closeViewer();
      } else if (cardIndex === viewerIndex) {
        viewerIndex = Math.min(viewerIndex, workflowCards.length - 2);
      } else if (cardIndex >= 0 && cardIndex < viewerIndex) {
        viewerIndex -= 1;
      }
    }

    if (queueId !== undefined) {
      const queueItem = queue.find((item) => item.id === queueId);
      if (queueItem?.inputPreviewUrl) {
        revokePreviewUrl(queueItem.inputPreviewUrl);
      }
      if (queueItem?.outputPreviewUrl) {
        revokePreviewUrl(queueItem.outputPreviewUrl);
      }
      queue = queue.filter((item) => item.id !== queueId);
      files = [];
      schedulePersistQueueState();
      void deleteQueuePayloads(queueId);
    }

    results = results.filter((result) => result.queueId !== queueId);

    if (queueId !== undefined && queueId !== null) {
      selectedQueueIds.delete(queueId);
      selectedQueueIds = selectedQueueIds;
    }

    if (queue.length === 0) {
      void reset(false);
    }
  }

  onMount(() => {
    const disposeAutomationApi = installAutomationApi({
      enqueueFiles: enqueueFilesFromAutomation,
      resetState: resetStateFromAutomation,
    });
    applyPreferencesToState(loadProcessingPreferences(globalThis));

    const unsubscribeLayout =
      typeof window !== "undefined"
        ? createLayoutModeStore(window).subscribe((mode) => {
            layoutMode = mode;
            document.documentElement.dataset.layout = mode;
          })
        : () => {};

    const handleVisibilityChange = () => {
      if (typeof document === "undefined") return;
      if (document.hidden) {
        lastPageHideAt = Date.now();
      } else {
        lastPageHideAt = null;
      }
      syncProcessingDiagnosticsSnapshot();
      recordLifecycleDiagnostics(globalThis, {
        type: "visibility-changed",
        hidden: document.hidden,
        workflowState,
      });
      if (
        document.hidden &&
        (workflowState === WORKFLOW_STATES.PROCESSING_ACTIVE ||
          workflowState === WORKFLOW_STATES.PROCESSING_PAUSING)
      ) {
        backgroundProcessingNotice =
          "Processing continues best-effort in the background, but your OS/browser may pause this tab.";
      } else {
        backgroundProcessingNotice = null;
        if (
          !document.hidden &&
          (workflowState === WORKFLOW_STATES.PROCESSING_ACTIVE ||
            workflowState === WORKFLOW_STATES.PROCESSING_PAUSING)
        ) {
          void acquireWakeLockIfNeeded();
        }
      }
    };

    const handlePageHide = () => {
      lastPageHideAt = Date.now();
      syncProcessingDiagnosticsSnapshot();
      recordLifecycleDiagnostics(globalThis, {
        type: "pagehide",
        context: buildCurrentDiagnosticsContext(),
      });
      void persistQueueStateSnapshot();
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", handlePageHide);
    }

    void (async () => {
      const mountSample = bumpAppMountCounter(globalThis);
      recordUserDiagnostics(globalThis, {
        type: "app-opened",
        launchSource,
        mountCount: mountSample.mountCount,
        priorMountCount: mountSample.priorMountCount,
      });
      const recoveredDiagnosticsReport = consumeRecoveredDiagnosticsReport(globalThis);
      if (recoveredDiagnosticsReport) {
        diagnosticsReport = recoveredDiagnosticsReport;
        diagnosticsReportText = serializeDiagnosticsReport(recoveredDiagnosticsReport);
        recordLifecycleDiagnostics(globalThis, {
          type: "recovered-popup-suppressed",
          reason: "manual-only",
          reportId: recoveredDiagnosticsReport.reportId,
          memoryIssueKind: recoveredDiagnosticsReport.incident?.memoryIssueKind || null,
        });
      }
      try {
        const persistedQueue = await loadQueueState();
        const restored = await initializeQueueFromPersistedState(persistedQueue);
        if (!restored) {
          queueRestoreNotice = null;
        }
      } catch (e) {
        console.warn("[UI] Failed to load persisted queue state:", e);
      }

      if (queue.length === 0) {
        await initializeQueueFromFiles(files);
      } else if (Array.isArray(files) && files.length > 0) {
        await enqueueFiles(files);
      }
      consumeLaunchIntent();
    })();

    return () => {
      processingRunId += 1;
      abortActiveProcessing();
      clearTimeout(noticeTimer);
      releaseResultUrls(results);
      void releaseWakeLock();

      if (typeof document !== "undefined") {
        document.removeEventListener(
          "visibilitychange",
          handleVisibilityChange,
        );
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("pagehide", handlePageHide);
      }


      unsubscribeLayout();

      disposeAutomationApi();
    };
  });
</script>

<input
  type="file"
  id="add-files"
  multiple={!restrictUploadToSingleFile}
  accept={ACCEPTED_IMAGE_INPUT_TYPES}
  hidden
  on:change={handleAddFiles}
/>

<EditorShell
  layout={layoutMode}
  adjustOpen={adjustOpen}
  empty={queue.length === 0}
>
  {#snippet headerPane()}
    {#if queue.length === 0}
      <div class="empty-header">
        <button
          type="button"
          class="icon-button"
          aria-label="Settings"
          data-testid="open-settings"
          on:click={openSettingsSurface}
        >
          <Icon name="settings" />
        </button>
      </div>
    {:else}
      <QueueHeader
        title={batch.title}
        subtitle={batch.subtitle ||
          (aiModelStatusVisible && processing && isAiModelDownloadNote(aiModelStatusMessage)
            ? aiModelStatusMessage
            : "")}
        converting={batch.converting}
        compact={layoutMode === "compact"}
        progressPercent={batch.progressPercent}
        queueControl={queueControlVisibility === "pause"
          ? "Pause"
          : queueControlVisibility === "resume"
            ? "Resume"
            : null}
        queueControlDisabled={workflowState === WORKFLOW_STATES.PROCESSING_PAUSING}
        onAdd={openAddPicker}
        onSettings={openSettingsSurface}
        onCancel={cancelCurrent}
        onQueueControl={handleQueueSmartControl}
      />
    {/if}
    <div class="messages" aria-live="polite">
      {#if error}
        <p class="message error-message" role="alert">{error}</p>
      {/if}
      {#if backgroundProcessingNotice}
        <p class="message">{backgroundProcessingNotice}</p>
      {/if}
      {#if queueRestoreNotice}
        <p class="message">{queueRestoreNotice}</p>
      {/if}
      {#if notice}
        <p class="message" data-testid="notice-message">{notice}</p>
      {/if}
    </div>
  {/snippet}

  {#snippet previewPane()}
    {#if queue.length === 0}
      <DropZone
        allowMultiple={!restrictUploadToSingleFile}
        on:files={handleDropZoneFiles}
      />
    {:else if activeCard && (activeDescription?.state === "failed" || activeDescription?.state === "cancelled")}
      <ComparePreview card={null} loadOutputBlob={getQueueOutputBlob}>
        <FailedItemPanel
          title={activeDescription.state === "failed" ? "Couldn't convert" : "Cancelled"}
          filename={activeCard.filename}
          reason={activeCard.error || activeCard.statusLabel}
          onRemove={() => removeImage(activeCard.queueId)}
          onCopy={() => copyItemDetails(activeCard)}
          onRetry={() => retryItem(activeCard.queueId)}
        />
      </ComparePreview>
    {:else}
      <ComparePreview
        card={activeCard}
        statusText={activeDescription && !activeCard?.hasComparePreview ? activeDescription.status : ""}
        progressPercent={activeDescription?.state === "converting" ? (activeCard?.progressPercent ?? 0) : null}
        bind:divider={dividerPosition}
        loadFullOutput={!(shouldAggressivelyReleaseQueueArtifacts && processing)}
        loadOutputBlob={getQueueOutputBlob}
        onExpand={adjustOpen ? undefined : () => openViewer(workflowCards.findIndex((card) => card.queueId === activeId))}
        onRemove={activeCard && !adjustOpen ? () => removeImage(activeCard.queueId) : undefined}
      />
    {/if}
  {/snippet}

  {#snippet captionPane()}
    {#if activeCard && activeDescription}
      <PreviewCaption
        filename={activeCard.filename}
        detail={captionDetail(activeDescription, {
          boostStops: maxContentBoostStops,
          processingPath: resultPathFor(activeCard.queueId),
          bytes: activeResult?.size,
        })}
        tone={activeDescription.state === "failed" || activeDescription.state === "cancelled" ? "error" : "normal"}
      />
    {/if}
  {/snippet}

  {#snippet queuePane()}
    {#if queueItems.length > 0}
      <QueueList
        items={queueItems}
        activeId={activeId}
        variant={layoutMode === "compact" ? "strip" : "list"}
        onSelect={selectItem}
        onRemove={removeImage}
        onAdd={openAddPicker}
      />
    {/if}
  {/snippet}

  {#snippet adjustPane()}
    {#if queue.length > 0}
      <AdjustPanel
        {quality}
        boostStops={maxContentBoostStops}
        {rotation}
        showTitle={layoutMode === "compact" || layoutMode === "expanded"}
        showDone={layoutMode === "compact"}
        boostNote={showPreservedGainMapNotice ? "Applies to new gain maps only" : ""}
        staleCount={showStalePrompt ? staleCount : 0}
        onQuality={applyAdjustQuality}
        onBoost={applyAdjustBoost}
        onRotation={applyAdjustRotation}
        onReset={resetAdjustments}
        onReprocess={reprocessSelectedStale}
        onDone={() => (adjustOpen = false)}
      />
    {/if}
  {/snippet}

  {#snippet actionsPane()}
    {#if queue.length === 0}
      <PickerButtons
        allowMultiple={!restrictUploadToSingleFile}
        onFiles={(picked) => handleDropZoneFiles({ detail: picked })}
      />
    {:else}
      <div class="action-bar" data-layout={layoutMode}>
        {#if layoutMode === "compact" && activeDescription?.state !== "failed" && activeDescription?.state !== "cancelled"}
          <button
            type="button"
            class="adjust-button"
            data-testid="open-adjust"
            on:click={() => (adjustOpen = true)}>Adjust</button
          >
        {/if}
        {#if layoutMode === "expanded"}
          <button
            type="button"
            data-testid="save-this"
            disabled={!activeCard?.hasOutput}
            on:click={() => openSaveSheet("this")}>Save this image</button
          >
        {/if}
        <button
          type="button"
          class="primary save-all"
          data-testid="save-all"
          disabled={!saveState.enabled}
          on:click={() => openSaveSheet("all")}>{saveState.label}</button
        >
      </div>
    {/if}
  {/snippet}

  {#snippet dropHintPane()}
    {#if queue.length > 0}
      <DropZone
        variant="hint"
        inputId="drop-hint-files"
        allowMultiple={!restrictUploadToSingleFile}
        on:files={handleDropZoneFiles}
      />
    {/if}
  {/snippet}
</EditorShell>

{#if openSheet === "settings"}
  <Sheet
    labelledBy="settings-title"
    placement={layoutMode === "compact" ? "full" : layoutMode === "half-open" ? "bottom" : "side"}
    fitSegment={layoutMode === "unfolded" || layoutMode === "half-open"}
    testId="settings-sheet"
    onClose={closeSheet}
  >
    <SettingsPanel
      values={{
        quality,
        stripExif,
        discardGainMap,
        backendPreference,
        checkpointing: gmnetCheckpointingPreference,
        keepScreenAwake: capabilities.supportsWakeLock ? keepScreenAwake : null,
      }}
      showWebGl={shouldShowWebGlBackendOption()}
      {appVersion}
      hasImages={queue.length > 0}
      onChange={applySettingChange}
      onDone={closeSheet}
      onDebugReport={() => openDiagnosticsReport("manual")}
      onRemoveAll={() => reset()}
      onAbout={onOpenAbout}
    >
      {#snippet advanced()}
        {#if runtimeStatusText}
          <p class="runtime-status" data-testid="runtime-status">{runtimeStatusText}</p>
        {/if}
        {#if showPipelineStatusCard}
          <ProcessingStatus
            event={latestPipelineEvent}
            complete={showPipelineCompleteSummary}
            statusLabel={pipelineStatusLabel}
            statusNote={pipelineStatusNote}
            overallProgress={pipelineOverallProgress}
            stageProgress={pipelineStageProgress}
            fileLabel={pipelineFileLabel}
            fileName={pipelineFileName}
            executionProvider={pipelineExecutionProvider}
            aiVisible={aiModelStatusVisible}
            aiMessage={aiModelStatusMessage}
            aiProgress={aiModelStatusProgress}
          />
        {/if}
        <OfflineReadinessCard
          state={pwaUpdateState}
          onValidate={onValidateOfflineReadiness}
          onRepair={onRepairOfflineReadiness}
        />
      {/snippet}
    </SettingsPanel>
  </Sheet>
{/if}

{#if openSheet === "export"}
  <Sheet
    labelledBy="save-title"
    placement="bottom"
    fitSegment={layoutMode === "half-open"}
    testId="save-sheet"
    onClose={closeSheet}
  >
    <SaveSheet
      allCount={saveState.queueIds.length}
      thisName={activeCard?.hasOutput ? activeCard.filename : null}
      bind:scope={saveScope}
      canShare={hasShareCapability}
      onShare={shareSelected}
      onDownload={downloadSelected}
      onClose={closeSheet}
    />
  </Sheet>
{/if}

{#if viewerOpen}
  <PhotoViewer
    cards={workflowCards}
    bind:index={viewerIndex}
    wide={isDesktopLayout}
    onClose={closeViewer}
  />
{/if}

<MobileInferenceWarningDialog
  open={mobileInferenceWarningOpen}
  acknowledgement={MOBILE_INFERENCE_ACKNOWLEDGEMENT}
  bind:value={mobileInferenceChallengeValue}
  isValid={isMobileInferenceAcknowledgementValid(
    mobileInferenceChallengeValue,
  )}
  onCancel={cancelMobileInferenceWarning}
  onProceed={proceedWithMobileInferenceWarning}
/>

<DiagnosticsReportDialog
  open={diagnosticsReportOpen}
  report={diagnosticsReport}
  reportText={diagnosticsReportText}
  onDismiss={dismissDiagnosticsReport}
  onShare={handleShareDiagnosticsReport}
  onCopy={handleCopyDiagnosticsReport}
/>

<style>
  .empty-header {
    display: flex;
    justify-content: flex-end;
    padding-top: 16px;
  }

  .icon-button {
    width: 44px;
    padding: 0;
    display: grid;
    place-items: center;
  }

  .messages {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .messages:empty {
    display: none;
  }

  .message {
    margin: 0 0 8px;
    padding: 10px 14px;
    border-radius: var(--radius-md);
    background: var(--surface-color);
    color: var(--text-secondary);
    font-size: 14px;
  }

  .error-message {
    color: var(--error);
  }

  .action-bar {
    display: flex;
    gap: 8px;
  }

  .action-bar button {
    min-height: 52px;
    border-radius: 26px;
    font-size: 16px;
  }

  .adjust-button {
    flex-grow: 1;
  }

  .save-all {
    flex-grow: 2;
  }

  .action-bar[data-layout="medium"] .save-all {
    min-height: 48px;
    border-radius: 24px;
  }

  .action-bar[data-layout="expanded"] {
    flex-direction: column;
  }

  .action-bar[data-layout="expanded"] button {
    min-height: 44px;
    border-radius: 22px;
    font-size: 15px;
  }

  .runtime-status {
    margin: 0;
    font-size: 13px;
    color: var(--text-secondary);
  }
</style>
