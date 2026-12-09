<script lang="ts">
  import { createEventDispatcher, onMount, tick } from "svelte";
  import DiagnosticsReportDialog from "./DiagnosticsReportDialog.svelte";
  import DropZone from "./DropZone.svelte";
  import FloatingSettingsButton from "./FloatingSettingsButton.svelte";
  import MobileInferenceWarningDialog from "./MobileInferenceWarningDialog.svelte";
  import OfflineReadinessCard from "./OfflineReadinessCard.svelte";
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
  let emphasizeShareOut = false;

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

  let activeMobileTab = "convert";
  let preserveConvertTabOnQueueDrain = false;
  let activeDesktopTab = "all";
  let openSheet = "none";
  let viewerOpen = false;
  let viewerIndex = -1;
  const activeQueueLaunchLeases = createQueueTokenRegistry();
  const activeQueueProcessTasks = createQueueTaskRegistry<Blob>();
  let selectionToggleState = "none";
  let queueControlVisibility = "hidden";
  let failedQueueCount = 0;
  let showQueueOverflow = false;
  let isDesktopLayout = false;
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
  $: showConvertPanel = isDesktopLayout || activeMobileTab === "convert";
  $: showResultsPanel = isDesktopLayout || activeMobileTab === "results";
  $: showSettingsPanel = isDesktopLayout;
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
  $: showQueueOverflow = queueUiState.showQueueOverflow;
  $: selectionToggleState = queueUiState.selectionToggleState;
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
  $: if (isDesktopLayout && openSheet === "settings") {
    openSheet = "none";
  }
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

  function setActiveTab(tab) {
    if (tab === "convert" && processing) {
      preserveConvertTabOnQueueDrain = true;
    } else if (tab !== "convert") {
      preserveConvertTabOnQueueDrain = false;
    }
    activeMobileTab = tab;
    openSheet = "none";
  }

  function consumeLaunchIntent() {
    if (launchIntentConsumed) return;
    launchIntentConsumed = true;

    const tab = String(launchIntent?.tab || "").toLowerCase();
    const action = String(launchIntent?.action || "").toLowerCase();

    if (tab === "results") {
      setActiveTab("results");
    }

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
    if (isDesktopLayout) {
      activeDesktopTab = "settings";
      return;
    }
    openSheet = "settings";
  }

  function openExportSheet() {
    openSheet = "export";
  }

  function openQueueSheet() {
    openSheet = "queue";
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

  function toggleSelectionSet() {
    if (selectionToggleState === "all") {
      deselectAll();
      return;
    }
    selectAll();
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

          if (!isDesktopLayout && results.length > 0) {
            if (preserveConvertTabOnQueueDrain) {
              preserveConvertTabOnQueueDrain = false;
            } else {
              activeMobileTab = "results";
            }
          }

          if (launchSource === "share-target" && results.length > 0) {
            activeMobileTab = "results";
            emphasizeShareOut = true;
            openSheet = "export";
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

  async function downloadSelected(asZip = false) {
    if (await resultExporter.download(results, selectedQueueIds, asZip)) {
      closeSheet();
    }
  }

  async function shareSelected() {
    if (await resultExporter.share(results, selectedQueueIds)) {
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
    emphasizeShareOut = false;

    rotation = 0;
    maxContentBoostStops = DEFAULT_MAX_CONTENT_BOOST_STOPS;
    quality = 0.95;
    discardGainMap = false;
    stripExif = false;
    keepScreenAwake = true;

    notice = null;
    error = null;
    activeMobileTab = "convert";
    preserveConvertTabOnQueueDrain = false;
    activeDesktopTab = "all";
    openSheet = "none";

    diagnosticsRecorder.clearActiveSession();
    await clearQueueState();
    await clearSessionQueuePayloads();
    dispatch("reset");
  }

  function removeImage(queueId) {
    const removed = results.find((result) => result.queueId === queueId);
    const cardIndex = workflowCards.findIndex((card) => card.queueId === queueId);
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
    let mediaQuery = null;
    let handleMediaChange = null;
    applyPreferencesToState(loadProcessingPreferences(globalThis));

    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function"
    ) {
      mediaQuery = window.matchMedia("(min-width: 1024px)");
      handleMediaChange = (event) => {
        isDesktopLayout = event.matches;
      };
      isDesktopLayout = mediaQuery.matches;

      if (typeof mediaQuery.addEventListener === "function") {
        mediaQuery.addEventListener("change", handleMediaChange);
      } else if (typeof mediaQuery.addListener === "function") {
        mediaQuery.addListener(handleMediaChange);
      }
    }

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


      if (mediaQuery && handleMediaChange) {
        if (typeof mediaQuery.removeEventListener === "function") {
          mediaQuery.removeEventListener("change", handleMediaChange);
        } else if (typeof mediaQuery.removeListener === "function") {
          mediaQuery.removeListener(handleMediaChange);
        }
      }

      disposeAutomationApi();
    };
  });
</script>

<div class="processor" class:desktop={isDesktopLayout}>
  {#if !isDesktopLayout}
    <div
      class="mobile-tab-bar"
      data-testid="mobile-tab-bar"
      aria-label="Editor tabs"
      role="tablist"
    >
      <button
        type="button"
        class="tab-btn"
        data-testid="tab-convert"
        role="tab"
        aria-selected={activeMobileTab === "convert"}
        aria-controls="panel-convert"
        on:click={() => setActiveTab("convert")}
      >
        Convert
      </button>
      <button
        type="button"
        class="tab-btn"
        data-testid="tab-results"
        role="tab"
        aria-selected={activeMobileTab === "results"}
        aria-controls="panel-results"
        on:click={() => setActiveTab("results")}
      >
        Results <span class="tab-badge">{results.length}</span>
      </button>
    </div>
  {/if}

  <div
    class="processor-layout"
    class:desktop-two-pane={isDesktopLayout}
    data-desktop-tab={activeDesktopTab}
    data-testid={isDesktopLayout ? "desktop-two-pane" : undefined}
  >
    <section class="controls-column">
      {#if showConvertPanel}
        <div
          class="controls card panel convert-panel"
          id="panel-convert"
          aria-label="Convert controls"
        >
          <div class="control-group" data-testid="quick-controls">
            <label for="boost">HDR Strength</label>
            <div class="range-wrapper">
              <input
                type="range"
                id="boost"
                min={MAX_CONTENT_BOOST_STOPS_RANGE.min}
                max={MAX_CONTENT_BOOST_STOPS_RANGE.max}
                step={MAX_CONTENT_BOOST_STOPS_RANGE.step}
                bind:value={maxContentBoostStops}
                on:input={(event) => {
                  maxContentBoostStops = clampMaxContentBoostStops(event?.target?.value);
                  handleSettingChange();
                }}
              />
              <span class="value">{maxContentBoostStops.toFixed(1)} stops</span>
            </div>
            {#if showPreservedGainMapNotice}
              <p class="hint preserved-gainmap-note">
                Preserved gain maps keep their source metadata. HDR strength only
                applies when generating a new gain map or after discarding the
                imported gain map.
              </p>
            {/if}
          </div>

          <div class="control-group horizontal">
            <label for="quality">Quality</label>
            <div class="select-wrapper">
              <select
                id="quality"
                bind:value={quality}
                on:change={handleSettingChange}
              >
                <option value={1.0}>Lossless</option>
                <option value={0.95}>High</option>
                <option value={0.75}>Medium</option>
                <option value={0.5}>Low</option>
              </select>
            </div>
          </div>

          <div class="actions compact-actions">
            <input
              type="file"
              id="add-files"
              multiple={ !restrictUploadToSingleFile }
              accept={ACCEPTED_IMAGE_INPUT_TYPES}
              style="display: none;"
              on:change={handleAddFiles}
            />
            <button
              class="secondary"
              on:click={() => document.getElementById("add-files").click()}
            >
              Add Images
            </button>
            {#if queueControlVisibility !== "hidden"}
              <button
                class="primary"
                data-testid="queue-smart-control"
                on:click={handleQueueSmartControl}
                disabled={workflowState === WORKFLOW_STATES.PROCESSING_PAUSING}
              >
                {queueControlVisibility === "pause" ? "Pause" : "Resume"}
              </button>
            {/if}
            {#if showQueueOverflow}
              <button
                class="secondary"
                type="button"
                data-testid="queue-overflow-trigger"
                aria-label="Open queue actions"
                on:click={openQueueSheet}
              >
                More
              </button>
            {/if}
          </div>

          {#if showPipelineStatusCard}
            <div
              class="pipeline-status"
              data-testid="pipeline-status"
              data-phase={latestPipelineEvent?.phase || ""}
              data-stage={latestPipelineEvent?.stage || ""}
              data-elapsed-ms={Math.round(latestPipelineEvent?.elapsedMs || 0)}
            >
              {#if showPipelineCompleteSummary}
                <p class="pipeline-title">Processing complete</p>
              {:else}
                <div class="pipeline-header-row">
                  <p class="pipeline-title">{pipelineStatusLabel}</p>
                  <p class="pipeline-percent">
                    {Math.round(pipelineOverallProgress)}%
                  </p>
                </div>

                {#if pipelineFileLabel}
                  <p class="help-text pipeline-file-label">
                    {pipelineFileLabel}
                  </p>
                {/if}

                {#if pipelineFileName}
                  <p
                    class="help-text pipeline-file-name"
                    data-testid="pipeline-file-name"
                  >
                    Processing: {pipelineFileName}
                  </p>
                {/if}

                <div
                  class="progress-track"
                  data-testid="pipeline-progress"
                  role="progressbar"
                  aria-label="Encoding progress"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  aria-valuenow={Math.round(pipelineOverallProgress)}
                >
                  <span
                    class="progress-fill"
                    style={`width: ${Math.round(pipelineOverallProgress)}%`}
                  ></span>
                </div>

                <div class="pipeline-meta-row">
                  <p class="help-text">
                    Stage {Math.round(pipelineStageProgress)}% • {latestPipelineEvent?.stage ||
                      "pipeline"}
                  </p>
                  <p class="help-text">
                    {formatMs(latestPipelineEvent?.elapsedMs)}
                  </p>
                </div>

                {#if aiModelStatusVisible}
                  <div
                    class="pipeline-ai-status"
                    data-testid="pipeline-ai-status"
                  >
                    <div class="pipeline-ai-header-row">
                      <p class="help-text pipeline-ai-message">
                        {aiModelStatusMessage}
                      </p>
                      {#if isAiModelDownloadNote(aiModelStatusMessage)}
                        <p class="help-text pipeline-ai-percent">
                          {Math.round(aiModelStatusProgress)}%
                        </p>
                      {/if}
                    </div>
                    {#if isAiModelDownloadNote(aiModelStatusMessage)}
                      <div
                        class="progress-track"
                        data-testid="pipeline-ai-progress"
                        role="progressbar"
                        aria-label="AI model progress"
                        aria-valuemin="0"
                        aria-valuemax="100"
                        aria-valuenow={Math.round(aiModelStatusProgress)}
                      >
                        <span
                          class="progress-fill"
                          style={`width: ${Math.round(aiModelStatusProgress)}%`}
                        ></span>
                      </div>
                    {:else}
                      <div
                        class="pipeline-ai-spinner"
                        data-testid="pipeline-ai-spinner"
                        aria-hidden="true"
                      ></div>
                    {/if}
                  </div>
                {:else if pipelineStatusNote}
                  <p class="help-text">{pipelineStatusNote}</p>
                {/if}

                {#if pipelineExecutionProvider}
                  <p
                    class="help-text"
                    data-testid="pipeline-execution-provider"
                  >
                    GMNet runtime: {formatExecutionProviderLabel(
                      pipelineExecutionProvider,
                    )}
                  </p>
                {/if}

                {#if typeof latestPipelineEvent?.gmnetMemoryMode === "string"}
                  <p class="help-text" data-testid="pipeline-memory-mode">
                    Memory mode: {latestPipelineEvent.gmnetMemoryMode}
                  </p>
                {/if}

                {#if Number.isFinite(latestPipelineEvent?.gmnetCheckpointTilesCompleted) && Number.isFinite(latestPipelineEvent?.gmnetCheckpointTilesTotal)}
                  <p
                    class="help-text"
                    data-testid="pipeline-checkpoint-progress"
                  >
                    Checkpoint progress: {Math.max(
                      0,
                      Math.floor(
                        Number(
                          latestPipelineEvent.gmnetCheckpointTilesCompleted,
                        ),
                      ),
                    )}/{Math.max(
                      0,
                      Math.floor(
                        Number(latestPipelineEvent.gmnetCheckpointTilesTotal),
                      ),
                    )}
                  </p>
                {/if}

                {#if latestPipelineEvent?.gmnetCheckpointResumed === true}
                  <p
                    class="help-text"
                    data-testid="pipeline-checkpoint-resumed"
                  >
                    Resumed from checkpoint
                  </p>
                {/if}

                {#if latestPipelineEvent?.phase === "pipeline-complete"}
                  <p class="help-text">
                    Slowest stage: {getSlowestStage(
                      latestPipelineEvent.stageDurationsMs,
                    ) || "n/a"}
                  </p>
                {/if}
              {/if}
            </div>
          {/if}

          {#if backgroundProcessingNotice}
            <p class="help-text notice">{backgroundProcessingNotice}</p>
          {/if}

          {#if queueRestoreNotice}
            <p class="help-text notice">{queueRestoreNotice}</p>
          {/if}

          {#if showStalePrompt && staleCount > 0}
            <div class="stale-prompt card" data-testid="stale-reprocess-prompt">
              <p>{staleCount} result(s) were generated with older settings.</p>
              <div class="stale-actions">
                <button class="primary small" on:click={reprocessSelectedStale}
                  >Reprocess</button
                >
              </div>
            </div>
          {/if}

          {#if notice}
            <p class="help-text notice" data-testid="notice-message">
              {notice}
            </p>
          {/if}
        </div>
      {/if}

      {#if showSettingsPanel}
        <div
          class="controls card panel settings-panel"
          id="panel-settings"
          aria-label="Processing settings"
        >
          <div data-testid="advanced-settings">
            <div class="control-group">
              <span class="label">Rotation</span>
              <div class="button-group">
                <button
                  on:click={() => rotate(-90)}
                  class="icon-btn"
                  title="Rotate Left"
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke-width="1.5"
                    stroke="currentColor"
                    class="w-6 h-6"
                  >
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      d="M9 15L3 9m0 0l6-6M3 9h12a6 6 0 010 12h-3"
                    />
                  </svg>
                  Left
                </button>
                <button
                  on:click={() => rotate(90)}
                  class="icon-btn"
                  title="Rotate Right"
                >
                  Right
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke-width="1.5"
                    stroke="currentColor"
                    class="w-6 h-6"
                  >
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      d="M15 15l6-6m0 0l-6-6m6 6H9a6 6 0 000 12h3"
                    />
                  </svg>
                </button>
                <span class="value">{rotation}°</span>
              </div>
            </div>

            <div class="control-group switch-group">
              <label class="switch">
                <input
                  type="checkbox"
                  aria-label="Discard existing gain map(s)"
                  bind:checked={discardGainMap}
                  on:change={handleSettingChange}
                />
                <span class="slider"></span>
              </label>
              <span class="switch-label">Discard existing gain map(s)</span>
            </div>

            <div class="control-group switch-group">
              <label class="switch">
                <input
                  type="checkbox"
                  aria-label="Strip EXIF data"
                  bind:checked={stripExif}
                  on:change={handleSettingChange}
                />
                <span class="slider"></span>
              </label>
              <span class="switch-label">Strip EXIF data</span>
            </div>

            {#if capabilities.supportsWakeLock}
              <div class="control-group switch-group">
                <label class="switch">
                  <input
                    type="checkbox"
                    aria-label="Keep screen awake while processing"
                  bind:checked={keepScreenAwake}
                    on:change={handleSettingChange}
                  />
                  <span class="slider"></span>
                </label>
                <span class="switch-label"
                  >Keep screen awake while processing</span
                >
              </div>
            {/if}

            <div class="control-group horizontal">
              <label for="backend-preference-select">Backend</label>
              <div class="select-wrapper">
                <select
                  id="backend-preference-select"
                  value={backendPreference}
                  on:change={handleBackendPreferenceChange}
                  data-testid="backend-preference-select"
                >
                  <option value="auto">Auto (Recommended)</option>
                  <option value="webgpu">WebGPU</option>
                  {#if shouldShowWebGlBackendOption()}
                    <option value="webgl">WebGL</option>
                  {/if}
                  <option value="wasm">WASM</option>
                </select>
              </div>
            </div>

            <div class="control-group horizontal">
              <label for="gmnet-memory-mode-select">GMNet Memory Mode</label>
              <div class="select-wrapper">
                <select
                  id="gmnet-memory-mode-select"
                  value={gmnetCheckpointingPreference}
                  on:change={handleGmnetCheckpointingPreferenceChange}
                  data-testid="gmnet-memory-mode-select"
                >
                  <option value="auto">Auto (Recommended)</option>
                  <option value="force">Force checkpointing</option>
                  <option value="off">In-memory only</option>
                </select>
              </div>
            </div>

            <OfflineReadinessCard
              state={pwaUpdateState}
              onValidate={onValidateOfflineReadiness}
              onRepair={onRepairOfflineReadiness}
            />
          </div>
        </div>
      {/if}
    </section>

    <section class="results-column">
      {#if error}
        <div class="error card">
          <h3>Error</h3>
          <p>{error}</p>
        </div>
      {/if}

      {#if showResultsPanel}
        <div
          class="results-container"
          data-testid="results-container"
          id="panel-results"
        >
          {#if workflowCards.length > 0}
            <div class="results">
              <div class="results-header">
                <div class="selection-controls compact">
                  <button class="text-btn" on:click={toggleSelectionSet}>
                    {selectionToggleState === "all"
                      ? "Clear Selection"
                      : "Select All"}
                  </button>
                  {#if isDesktopLayout}
                    <button
                      class="secondary small"
                      data-testid="results-discard-all"
                      on:click={() => reset()}
                    >
                      Clear
                    </button>
                  {/if}
                  {#if isDesktopLayout}
                    <button
                      class="primary small"
                      on:click={openExportSheet}
                      data-testid={emphasizeShareOut
                        ? "share-out-cta"
                        : undefined}
                    >
                      Export ({selectedQueueIds.size})
                    </button>
                  {/if}
                </div>
              </div>

              {#if !isDesktopLayout}
                <div class="results-tools" data-testid="mobile-results-tools">
                  <div class="button-group results-rotation-controls">
                    <button
                      on:click={() => rotate(-90)}
                      class="icon-btn"
                      title="Rotate Left"
                      data-testid="results-rotate-left"
                    >
                      Rotate Left
                    </button>
                    <button
                      on:click={() => rotate(90)}
                      class="icon-btn"
                      title="Rotate Right"
                      data-testid="results-rotate-right"
                    >
                      Rotate Right
                    </button>
                    <span class="value">{rotation}°</span>
                  </div>
                  {#if hasRotationStaleResults}
                    <div class="stale-actions">
                      <button
                        class="secondary small"
                        data-testid="results-reprocess-btn"
                        on:click={reprocessSelectedStale}
                      >
                        Reprocess
                      </button>
                    </div>
                  {/if}
                </div>
              {/if}

              <div class="grid" data-testid="results-grid">
                {#each workflowCards as card, i}
                  <div
                    class="result-card card"
                    data-testid={`workflow-card-${i}`}
                    class:selected={selectedQueueIds.has(card.queueId)}
                    class:pending={card.status === QUEUE_ITEM_STATES.QUEUED ||
                      card.status === QUEUE_ITEM_STATES.PROCESSING}
                    class:stale={card.status === QUEUE_ITEM_STATES.STALE}
                    class:failed={card.status === QUEUE_ITEM_STATES.FAILED}
                  >
                    {#if card.isSelectable}
                      <div class="selection-indicator">
                        <button
                          type="button"
                          class="selection-toggle"
                          on:click|stopPropagation={() => toggleSelection(card.queueId)}
                          aria-label={`Toggle selection for ${card.filename}`}
                          data-testid={card.hasOutput
                            ? `result-select-${i}`
                            : `workflow-card-select-${i}`}
                        >
                          {#if selectedQueueIds.has(card.queueId)}
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              viewBox="0 0 24 24"
                              fill="currentColor"
                              class="w-6 h-6"
                            >
                              <path
                                fill-rule="evenodd"
                                d="M2.25 12c0-5.385 4.365-9.75 9.75-9.75s9.75 4.365 9.75 9.75-4.365 9.75-9.75 9.75S2.25 17.385 2.25 12zm13.36-1.814a.75.75 0 10-1.22-.872l-3.236 4.53L9.53 12.22a.75.75 0 00-1.06 1.06l2.25 2.25a.75.75 0 001.14-.094l3.75-5.25z"
                                clip-rule="evenodd"
                              />
                            </svg>
                          {:else}
                            <div class="circle"></div>
                          {/if}
                        </button>
                      </div>
                    {/if}

                    <button
                      class="remove-btn"
                      on:click|stopPropagation={() => removeImage(card.queueId)}
                      title="Remove image"
                    >
                      <svg
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                        class="w-5 h-5"
                      >
                        <path
                          fill-rule="evenodd"
                          d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25zm-1.72 6.97a.75.75 0 10-1.06 1.06L10.94 12l-1.72 1.72a.75.75 0 101.06 1.06L12 13.06l1.72 1.72a.75.75 0 101.06-1.06L13.06 12l1.72-1.72a.75.75 0 10-1.06-1.06L12 10.94l-1.72-1.72z"
                          clip-rule="evenodd"
                        />
                      </svg>
                    </button>

                    <div class="preview">
                      <button
                        type="button"
                        class="preview-btn"
                        on:click={() => openViewer(i)}
                        data-testid={`result-thumbnail-${i}`}
                        aria-label={`Open ${card.filename}`}
                      >
                        <img src={card.previewUrl} alt={card.previewAlt} />
                        {#if card.overlayVisible}
                          <div
                            class="card-progress-overlay"
                            data-testid={`workflow-card-progress-${i}`}
                          >
                            <div
                              class="card-progress-ring"
                              role="progressbar"
                              aria-label={`${card.filename} progress`}
                              aria-valuemin="0"
                              aria-valuemax="100"
                              aria-valuenow={card.progressPercent || 0}
                              style={`--progress:${card.progressPercent || 0};`}
                            ></div>
                          </div>
                        {/if}
                      </button>
                    </div>
                    <div class="info">
                      <p class="filename">{card.filename}</p>
                      {#if card.hasOutput}
                        <p class="size">
                          {((results.find((result) => result.queueId === card.queueId)?.size || 0) / 1024 / 1024).toFixed(2)} MB
                        </p>
                      {/if}
                      <p class="status-tag">
                        {card.statusLabel}
                      </p>
                      {#if card.error}
                        <p class="size">{card.error}</p>
                      {/if}
                    </div>
                  </div>
                {/each}
              </div>
            </div>
          {:else if !processing}
            {#if queue.length === 0}
              <div class="results-placeholder card results-empty-gallery">
                <DropZone allowMultiple={!restrictUploadToSingleFile} on:files={handleDropZoneFiles} />
              </div>
            {:else}
              <div class="results-placeholder card">
                <p>No results yet. Process an image from the Convert tab.</p>
              </div>
            {/if}
          {/if}
        </div>
      {/if}
    </section>
  </div>

  {#if !isDesktopLayout && activeMobileTab === "results" && workflowCards.length > 0}
    <div class="mobile-action-bar" data-testid="mobile-action-bar">
      <button
        class="secondary"
        data-testid="results-discard-all"
        on:click={() => reset()}
      >
        Clear
      </button>
      <button
        class="primary"
        on:click={openExportSheet}
        data-testid={emphasizeShareOut ? "share-out-cta" : undefined}
      >
        Export ({selectedQueueIds.size})
      </button>
    </div>
  {/if}

  {#if !showSettingsPanel && openSheet !== "settings"}
    <FloatingSettingsButton
      liftedForUpdate={Boolean(pwaUpdateState?.notificationVisible)}
      onOpen={openSettingsSurface}
    />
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

  {#if openSheet !== "none"}
    <button
      class="sheet-backdrop"
      type="button"
      aria-label="Close panel"
      on:click={closeSheet}
    ></button>
  {/if}

  {#if openSheet === "settings" && !isDesktopLayout}
    <div class="sheet-card" data-testid="settings-sheet">
      <div class="sheet-header">
        <span class="sheet-title">Settings</span>
        <button class="text-btn" on:click={closeSheet}>Done</button>
      </div>

      <div data-testid="advanced-settings">
        <div class="control-group switch-group">
          <label class="switch">
            <input
              type="checkbox"
              aria-label="Discard existing gain map(s)"
                  bind:checked={discardGainMap}
              on:change={handleSettingChange}
            />
            <span class="slider"></span>
          </label>
          <span class="switch-label">Discard existing gain map(s)</span>
        </div>

        <div class="control-group switch-group">
          <label class="switch">
            <input
              type="checkbox"
              aria-label="Strip EXIF data"
                  bind:checked={stripExif}
              on:change={handleSettingChange}
            />
            <span class="slider"></span>
          </label>
          <span class="switch-label">Strip EXIF data</span>
        </div>

        {#if capabilities.supportsWakeLock}
          <div class="control-group switch-group">
            <label class="switch">
              <input
                type="checkbox"
                aria-label="Keep screen awake while processing"
                  bind:checked={keepScreenAwake}
                on:change={handleSettingChange}
              />
              <span class="slider"></span>
            </label>
            <span class="switch-label">Keep screen awake while processing</span>
          </div>
        {/if}

        <div class="control-group horizontal">
          <label for="backend-preference-select-mobile">Backend</label>
          <div class="select-wrapper">
            <select
              id="backend-preference-select-mobile"
              value={backendPreference}
              on:change={handleBackendPreferenceChange}
              data-testid="backend-preference-select-mobile"
            >
              <option value="auto">Auto (Recommended)</option>
              <option value="webgpu">WebGPU</option>
              {#if shouldShowWebGlBackendOption()}
                <option value="webgl">WebGL</option>
              {/if}
              <option value="wasm">WASM</option>
            </select>
          </div>
        </div>

        <div class="control-group horizontal">
          <label for="gmnet-memory-mode-select-mobile">GMNet Memory Mode</label>
          <div class="select-wrapper">
            <select
              id="gmnet-memory-mode-select-mobile"
              value={gmnetCheckpointingPreference}
              on:change={handleGmnetCheckpointingPreferenceChange}
              data-testid="gmnet-memory-mode-select-mobile"
            >
              <option value="auto">Auto (Recommended)</option>
              <option value="force">Force checkpointing</option>
              <option value="off">In-memory only</option>
            </select>
          </div>
        </div>

        <OfflineReadinessCard
          state={pwaUpdateState}
          onValidate={onValidateOfflineReadiness}
          onRepair={onRepairOfflineReadiness}
        />

        <div class="control-group">
          <button
            type="button"
            class="secondary"
            data-testid="open-debug-report"
            on:click={() => openDiagnosticsReport("manual")}
          >
            Send debug report
          </button>
        </div>
      </div>
    </div>
  {/if}

  {#if openSheet === "queue"}
    <div class="sheet-card" data-testid="queue-sheet">
      <div class="sheet-header">
        <h3>Queue</h3>
        <button class="text-btn" on:click={closeSheet}>Done</button>
      </div>

      <div class="sheet-actions">
        {#if canCancelCurrent}
          <button
            class="secondary"
            data-testid="cancel-current-control"
            on:click={cancelCurrent}
          >
            Stop
          </button>
        {/if}
        {#if failedQueueCount > 0}
          <button class="primary" on:click={retryFailedQueueItems}>
            Retry failed
          </button>
        {/if}
        <button
          class="secondary"
          data-testid="results-discard-all"
          on:click={() => reset()}
        >
          Clear
        </button>
      </div>
    </div>
  {/if}

  {#if openSheet === "export"}
    <div class="sheet-card" data-testid="export-sheet">
      <div class="sheet-header">
        <h3>Export</h3>
        <button class="text-btn" on:click={closeSheet}>Done</button>
      </div>

      <p class="help-text">
        {#if selectedQueueIds.size === 0}
          Select at least one result to export.
        {:else}
          {selectedQueueIds.size} item(s) selected.
        {/if}
      </p>

      <div class="sheet-actions">
        {#if selectedQueueIds.size > 1}
          <div class="download-separate-action">
            <button
              class="primary"
              on:click={() => downloadSelected(false)}
              disabled={selectedQueueIds.size === 0}
            >
              Download as separate files
            </button>
            <span class="download-tooltip-anchor">
              <button
                class="info-icon"
                type="button"
                aria-label="About separate file downloads">i</button
              >
              <span class="download-tooltip" role="tooltip">
                Not all browsers allow downloading multiple separate files
                simultaneously.
              </span>
            </span>
          </div>
        {:else}
          <button
            class="primary"
            on:click={() => downloadSelected(false)}
            disabled={selectedQueueIds.size === 0}
          >
            Download
          </button>
        {/if}
        {#if selectedQueueIds.size > 1}
          <button class="primary" on:click={() => downloadSelected(true)}
            >Download as single ZIP file</button
          >
        {/if}
        {#if hasShareCapability}
          <button
            class="primary share-btn"
            on:click={shareSelected}
            disabled={selectedQueueIds.size === 0}
            title="Share to other apps"
            data-testid={emphasizeShareOut ? "share-out-cta" : undefined}
          >
            Share
          </button>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .processor {
    width: 100%;
    margin: 0 auto;
    display: grid;
    gap: 0.85rem;
  }

  .mobile-tab-bar {
    position: sticky;
    top: 0.5rem;
    z-index: 15;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.3rem;
    padding: 0.28rem;
    border: 1px solid transparent;
    background: var(--surface-muted);
    backdrop-filter: blur(14px);
    border-radius: 12px;
    box-shadow: var(--shadow-sm);
  }

  .tab-btn {
    border: 1px solid transparent;
    background: transparent;
    color: var(--text-muted);
    min-height: 44px;
    border-radius: 12px;
    font-size: 0.86rem;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
  }

  .tab-btn[aria-selected="true"] {
    background: var(--surface-selected);
    border-color: var(--divider-subtle);
    color: var(--text-color);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.05);
  }

  .tab-badge {
    min-width: 1.5rem;
    height: 1.5rem;
    border-radius: 12px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: color-mix(in srgb, var(--primary-color) 26%, transparent);
    color: var(--text-color);
    font-size: 0.76rem;
    font-weight: 700;
    padding: 0 0.2rem;
  }

  .processor-layout {
    display: grid;
    gap: 0.85rem;
  }

  .controls-column,
  .results-column {
    display: grid;
    gap: 1rem;
    min-width: 0;
  }

  .panel {
    display: grid;
    gap: 1.25rem;
  }

  .error h3 {
    margin: 0;
    font-size: 1.1rem;
  }

  .control-group {
    text-align: left;
    display: grid;
    gap: 0.5rem;
    padding-block: 0.5rem;
  }

  .control-group.horizontal {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    flex-wrap: wrap;
  }

  .control-group.horizontal label {
    margin-bottom: 0;
    min-width: max-content;
  }

  .switch-group {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    margin-bottom: 0;
    min-height: 56px;
    border-bottom: 1px solid var(--divider-subtle);
    flex-direction: row-reverse;
    justify-content: space-between;
  }

  .switch-label {
    cursor: pointer;
  }

  .switch {
    position: relative;
    display: inline-block;
    width: 51px;
    height: 44px;
    flex-shrink: 0;
  }

  .switch input {
    opacity: 0;
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
  }

  .slider {
    position: absolute;
    cursor: pointer;
    top: 6px;
    left: 0;
    right: 0;
    bottom: 7px;
    background-color: var(--border-subtle);
    transition: 0.2s;
    border-radius: 34px;
  }

  .slider:before {
    position: absolute;
    content: "";
    height: 27px;
    width: 27px;
    left: 2px;
    bottom: 2px;
    box-shadow: 0 2px 4px #0002;
    background-color: #ffffff;
    transition: 0.2s;
    border-radius: 50%;
  }

  input:checked + .slider {
    background-color: #34c759;
  }

  input:focus + .slider {
    box-shadow: 0 0 0 2px
      color-mix(in srgb, var(--primary-color) 45%, transparent);
  }

  input:checked + .slider:before {
    transform: translateX(20px);
  }

  label,
  .label {
    display: block;
    margin-bottom: 0.2rem;
    font-weight: 560;
    font-size: 0.94rem;
    letter-spacing: 0.01em;
    color: var(--text-secondary);
  }

  .range-wrapper,
  .select-wrapper,
  .button-group {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }

  .button-group {
    flex-wrap: wrap;
  }

  input[type="range"] {
    flex: 1;
    min-width: 0;
    height: 44px;
    border-radius: 12px;
    background: transparent;
    outline: none;
    -webkit-appearance: none;
    appearance: none;
  }

  input[type="range"]::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 4px;
    background: var(--primary-color);
  }

  input[type="range"]::-moz-range-track {
    height: 4px;
    border-radius: 4px;
    background: var(--primary-color);
  }

  select {
    flex: 1;
    min-height: 44px;
    padding: 0.62rem 0.78rem;
    border-radius: 12px;
    border: 1px solid var(--border-subtle);
    background-color: color-mix(in srgb, var(--surface-color) 94%, transparent);
    color: var(--text-color);
    font-size: 0.93rem;
    cursor: pointer;
  }

  input[type="range"]::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 28px;
    height: 28px;
    margin-top: -12px;
    box-shadow: 0 2px 6px #0003;
    background: #ffffff;
    border-radius: 50%;
    cursor: pointer;
  }

  input[type="range"]::-moz-range-thumb {
    width: 20px;
    height: 20px;
    background: var(--primary-color);
    border-radius: 50%;
    border: none;
    cursor: pointer;
  }

  .value {
    font-family: ui-monospace, Menlo, Monaco, "Cascadia Mono", "Segoe UI Mono",
      "Liberation Mono", monospace;
    font-size: 0.88rem;
    min-width: 3ch;
    color: var(--text-color);
  }

  .help-text {
    font-size: 0.8rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .icon-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    min-height: 44px;
    padding: 0.52rem 0.82rem;
    background-color: color-mix(in srgb, var(--surface-color) 52%, transparent);
    border: 1px solid var(--border-subtle);
    color: var(--text-color);
    border-radius: 12px;
    cursor: pointer;
  }

  .icon-btn svg {
    width: 1.1rem;
    height: 1.1rem;
  }

  .icon-btn:hover {
    border-color: var(--primary-color);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    justify-content: flex-start;
  }

  .compact-actions button {
    flex: 1;
    min-width: 130px;
  }

  .stale-prompt {
    padding: 0.8rem;
    display: grid;
    gap: 0.55rem;
  }

  .stale-prompt p {
    margin: 0;
    font-size: 0.9rem;
  }

  .stale-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.55rem;
    align-items: center;
  }

  .notice {
    color: var(--text-color);
  }

  .pipeline-status {
    margin-top: 0.2rem;
    padding: 0.72rem;
    border: 1px solid var(--border-subtle);
    border-radius: 14px;
    background: color-mix(in srgb, var(--surface-color) 68%, transparent);
    display: grid;
    gap: 0.45rem;
  }

  .pipeline-status .help-text {
    margin: 0;
  }

  .pipeline-header-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 0.6rem;
  }

  .pipeline-title {
    margin: 0;
    font-size: 0.92rem;
    font-weight: 700;
    color: var(--text-color);
  }

  .pipeline-percent {
    margin: 0;
    font-size: 0.95rem;
    font-weight: 700;
    color: var(--primary-color);
  }

  .pipeline-file-label {
    color: var(--text-muted);
  }

  .pipeline-file-name {
    color: var(--text-color);
    font-weight: 600;
    word-break: break-word;
  }

  .pipeline-ai-status {
    display: grid;
    gap: 0.45rem;
  }

  .pipeline-ai-header-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
  }

  .pipeline-ai-message {
    color: var(--text-color);
  }

  .pipeline-ai-percent {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .pipeline-ai-spinner {
    width: 16px;
    height: 16px;
    border: 2px solid color-mix(in srgb, var(--text-muted) 35%, transparent);
    border-left-color: var(--primary-color);
    border-radius: 50%;
    animation: spin 0.9s linear infinite;
  }

  .progress-track {
    width: 100%;
    height: 8px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--text-muted) 35%, transparent);
    overflow: hidden;
  }

  .progress-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--primary-color);
  }

  button.primary {
    background: var(--primary-color);
    color: var(--text-on-primary);
    border: 1px solid transparent;
    min-height: 44px;
    padding: 0.62rem 0.98rem;
    font-size: 0.92rem;
    font-weight: 700;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
  }

  button.primary.small {
    min-height: 44px;
    padding: 0.45rem 0.85rem;
    font-size: 0.86rem;
    font-weight: 600;
  }

  .share-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.45rem;
    width: 100%;
    white-space: nowrap;
  }

  button.secondary {
    background-color: var(--surface-muted);
    border: 1px solid var(--border-subtle);
    color: var(--text-color);
    min-height: 44px;
    padding: 0.52rem 0.86rem;
    font-size: 0.9rem;
    font-weight: 550;
  }

  button.secondary:hover {
    border-color: var(--primary-color);
  }

  button.text-btn {
    background: none;
    border: none;
    color: var(--primary-color);
    min-height: 44px;
    padding: 0.2rem 0.35rem;
    font-size: 0.9rem;
    font-weight: 600;
  }

  button.text-btn:hover {
    text-decoration: underline;
  }

  button:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .results-container {
    position: relative;
    min-height: 220px;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .results {
    display: grid;
    gap: 0.75rem;
  }

  .results-header {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.55rem;
  }

  .selection-controls {
    display: flex;
    gap: 0.35rem;
    align-items: center;
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .selection-controls.compact {
    gap: 0.5rem;
  }

  .results-tools {
    display: grid;
    gap: 0.45rem;
  }

  .results-rotation-controls {
    align-items: center;
  }

  .results-rotation-controls .value {
    margin-left: auto;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 0.65rem;
  }

  .result-card {
    padding: 0.42rem;
    display: flex;
    flex-direction: column;
    gap: 0.42rem;
    position: relative;
    cursor: default;
    border: 1px solid var(--divider-subtle);
    transition:
      transform 0.15s ease,
      border-color 0.15s ease,
      background-color 0.15s ease,
      box-shadow 0.15s ease;
    background: var(--surface-color);
    box-shadow: none;
  }

  .result-card:hover {
    transform: translateY(-1px);
    border-color: color-mix(
      in srgb,
      var(--primary-color) 22%,
      var(--border-subtle)
    );
  }

  .result-card.selected {
    border-color: var(--primary-color);
    background-color: color-mix(
      in srgb,
      var(--surface-interactive) 78%,
      transparent
    );
    box-shadow: 0 0 0 1px
      color-mix(in srgb, var(--primary-color) 18%, transparent);
  }

  .result-card.stale {
    border-color: var(--queue-stale);
  }

  .result-card.failed {
    border-color: var(--queue-failed);
  }

  .selection-indicator {
    position: absolute;
    top: 0.7rem;
    right: 0.7rem;
    z-index: 2;
    color: var(--primary-color);
  }

  .selection-toggle {
    border: none;
    background: transparent;
    padding: 0;
    margin: 0;
    cursor: pointer;
    display: grid;
    place-items: center;
  }

  .remove-btn {
    position: absolute;
    top: 0.7rem;
    left: 0.7rem;
    z-index: 2;
    background: rgba(0, 0, 0, 0.45);
    border: none;
    border-radius: 50%;
    width: 28px;
    height: 28px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    padding: 0;
    cursor: pointer;
    transition: background 0.2s;
    min-height: 28px;
  }

  .remove-btn:hover {
    background: rgba(255, 69, 58, 0.9);
  }

  .selection-indicator svg {
    width: 24px;
    height: 24px;
    background: color-mix(in srgb, var(--surface-raised) 80%, transparent);
    border-radius: 50%;
  }

  .circle {
    width: 20px;
    height: 20px;
    border: 2px solid var(--text-muted);
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.45);
  }

  .preview-btn {
    border: none;
    background: transparent;
    padding: 0;
    margin: 0;
    width: 100%;
    border-radius: 12px;
    overflow: hidden;
    display: block;
    cursor: zoom-in;
    position: relative;
  }

  .preview img {
    width: 100%;
    height: auto;
    display: block;
    aspect-ratio: 1 / 1;
    object-fit: cover;
    transition:
      opacity 0.15s ease,
      filter 0.15s ease;
  }

  .result-card.pending .preview img {
    opacity: 0.62;
    filter: saturate(0.88) brightness(0.84);
  }

  .card-progress-overlay {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, black 28%, transparent);
    pointer-events: none;
  }

  .card-progress-ring {
    --size: 58px;
    width: var(--size);
    height: var(--size);
    border-radius: 50%;
    background:
      radial-gradient(circle closest-side, rgba(15, 23, 42, 0.88) 72%, transparent 73% 100%),
      conic-gradient(
        var(--primary-color) calc(var(--progress) * 1%),
        color-mix(in srgb, var(--text-muted) 30%, transparent) 0
      );
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.28);
  }

  .info {
    text-align: left;
    padding: 0 0.2rem;
  }

  .filename {
    font-weight: 600;
    margin: 0 0 0.12rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 0.84rem;
  }

  .size {
    font-size: 0.76rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .status-tag {
    margin: 0.18rem 0 0;
    font-size: 0.68rem;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .error {
    border-left: 4px solid #dc3d33;
    color: #dc3d33;
  }

  .results-placeholder {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.92rem;
  }

  .results-placeholder p {
    margin: 0;
  }

  .mobile-action-bar {
    position: sticky;
    bottom: calc(env(safe-area-inset-bottom, 0px) + 0.5rem);
    z-index: 14;
    display: flex;
    gap: 0.5rem;
    padding: 0.45rem;
    border: 1px solid var(--border-subtle);
    background: color-mix(in srgb, var(--surface-active) 92%, transparent);
    backdrop-filter: blur(16px);
    border-radius: 12px;
    box-shadow: var(--shadow-sm);
  }

  .mobile-action-bar button {
    flex: 1;
  }

  .sheet-backdrop {
    position: fixed;
    inset: 0;
    border: none;
    padding: 0;
    margin: 0;
    background: rgba(7, 11, 14, 0.28);
    z-index: 29;
  }

  .sheet-card {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    bottom: 0;
    width: min(100%, 600px);
    max-height: min(88dvh, 800px);
    overflow: auto;
    padding: 24px 20px calc(24px + env(safe-area-inset-bottom, 0px));
    border-radius: 28px 28px 0 0;
    border: 1px solid var(--border-subtle);
    background: color-mix(in srgb, var(--surface-active) 96%, transparent);
    z-index: 30;
    display: grid;
    gap: 0.75rem;
    box-shadow: var(--shadow-lg);
    backdrop-filter: blur(24px) saturate(160%);
    -webkit-backdrop-filter: blur(24px) saturate(160%);
  }

  .sheet-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
  }

  .sheet-title {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -0.02em;
  }

  .sheet-header h3 {
    margin: 0;
    font-size: 1rem;
  }

  .sheet-actions {
    display: grid;
    gap: 0.55rem;
  }

  .download-separate-action {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.45rem;
    align-items: center;
  }

  .download-tooltip-anchor {
    position: relative;
    display: grid;
    place-items: center;
  }

  .info-icon {
    width: 44px;
    height: 44px;
    min-width: 44px;
    min-height: 44px;
    border-radius: 12px;
    border: 1px solid var(--border-subtle);
    background: var(--surface-muted);
    color: var(--text-color);
    font-weight: 700;
    line-height: 1;
    padding: 0;
  }

  .download-tooltip {
    position: absolute;
    right: 0;
    bottom: calc(100% + 0.4rem);
    width: min(280px, 70vw);
    padding: 0.5rem 0.6rem;
    border-radius: 12px;
    border: 1px solid var(--border-subtle);
    background: color-mix(in srgb, var(--surface-active) 96%, transparent);
    color: var(--text-color);
    font-size: 0.78rem;
    line-height: 1.35;
    box-shadow: var(--shadow-lg);
    opacity: 0;
    pointer-events: none;
    transform: translateY(4px);
    transition:
      opacity 0.15s ease,
      transform 0.15s ease;
    z-index: 5;
  }

  .download-tooltip-anchor:hover .download-tooltip,
  .download-tooltip-anchor:focus-within .download-tooltip {
    opacity: 1;
    transform: translateY(0);
  }

  :global(button:focus-visible),
  :global(input:focus-visible),
  :global(select:focus-visible),
  :global([tabindex]:focus-visible) {
    outline: 2px solid color-mix(in srgb, var(--primary-color) 55%, transparent);
    outline-offset: 2px;
  }

  @media (min-width: 768px) {
    .grid {
      grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    }
  }

  @media (min-width: 1024px) {
    .processor {
      gap: 1.2rem;
    }

    .desktop-two-pane {
      grid-template-columns: minmax(320px, 390px) minmax(0, 1fr);
      align-items: start;
      gap: 1rem;
    }

    .controls-column {
      position: sticky;
      top: 1rem;
      max-height: calc(100vh - 2rem);
      overflow: auto;
      padding-right: 0.2rem;
    }

    .mobile-action-bar {
      display: none;
    }

    .results-column {
      min-height: 50vh;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .result-card,
    .tab-btn,
    .icon-btn,
    .progress-fill {
      transition: none;
      animation: none;
    }
  }
</style>
