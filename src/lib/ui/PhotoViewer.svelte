<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { recordStorageDiagnostics } from "../diagnostics-events.ts";
  import { getQueueOutputBlob } from "../share-store.ts";
  import {
    clampPan,
    clampZoomScale,
    classifySwipe,
    isDoubleTap,
    touchDistance,
    VIEWER_ZOOM_SCALE,
  } from "./viewer-gestures.ts";

  /** Cards from `selectWorkflowCards`. */
  export let cards = [];
  /** Index of the shown card; bound by the parent. */
  export let index = 0;
  /** Wide layouts fade the chrome and show prev/next and a filmstrip. */
  export let wide = false;
  export let onClose = () => {};

  const BOUNCE_RESET_MS = 180;
  const CHROME_IDLE_MS = 1600;

  let touchStart = null;
  let touchCurrent = null;
  let bounceDirection = "none";
  let bounceTimeout = null;
  let zoomScale = 1;
  let panX = 0;
  let panY = 0;
  let dragActive = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let compareActive = false;
  let chromeVisible = false;
  let chromeTimeout = null;
  let lastTap = { time: 0, x: 0, y: 0 };
  let pinchStartDistance = null;
  let pinchStartScale = 1;
  let outputFullUrl = "";
  let hydrationRun = 0;
  let hydratedQueueId = null;
  let filmstripElement = null;

  $: card = index >= 0 && index < cards.length ? cards[index] : null;
  $: hasComparePreview = Boolean(card?.hasComparePreview);
  $: previewKind = hasComparePreview ? (compareActive ? "source" : "compare") : "single";
  $: imageSrc =
    previewKind === "source"
      ? card?.sourcePreviewUrl
      : outputFullUrl || card?.comparePreviewUrl || card?.previewUrl || "";
  $: isZoomed = zoomScale > 1;
  $: effectiveChromeVisible = !wide || chromeVisible;
  $: if (card && card.queueId !== hydratedQueueId) {
    hydratedQueueId = card.queueId;
    resetEphemeralState();
    void hydrateOutput(card.queueId);
  }
  $: if (wide && cards.length > 1 && index >= 0) {
    void scrollFilmstripToActive(index);
  }

  function clearBounceTimeout() {
    if (bounceTimeout !== null) {
      clearTimeout(bounceTimeout);
      bounceTimeout = null;
    }
  }

  function triggerBounce(direction) {
    bounceDirection = direction;
    clearBounceTimeout();
    bounceTimeout = setTimeout(() => {
      bounceDirection = "none";
      bounceTimeout = null;
    }, BOUNCE_RESET_MS);
  }

  function resetTransform() {
    zoomScale = 1;
    panX = 0;
    panY = 0;
    dragActive = false;
    dragStartX = 0;
    dragStartY = 0;
    lastTap = { time: 0, x: 0, y: 0 };
    pinchStartDistance = null;
    pinchStartScale = 1;
  }

  function clearChromeTimeout() {
    if (chromeTimeout !== null) {
      clearTimeout(chromeTimeout);
      chromeTimeout = null;
    }
  }

  function scheduleChromeHide() {
    if (!wide) return;
    clearChromeTimeout();
    chromeTimeout = setTimeout(() => {
      chromeVisible = false;
      chromeTimeout = null;
    }, CHROME_IDLE_MS);
  }

  function resetEphemeralState() {
    resetTransform();
    compareActive = false;
    chromeVisible = false;
    clearChromeTimeout();
    touchStart = null;
    touchCurrent = null;
    bounceDirection = "none";
  }

  function viewportSize() {
    return {
      width: typeof window !== "undefined" ? window.innerWidth || 0 : 0,
      height: typeof window !== "undefined" ? window.innerHeight || 0 : 0,
    };
  }

  function setPan(x, y) {
    const next = clampPan(x, y, zoomScale, viewportSize());
    panX = next.x;
    panY = next.y;
  }

  function setZoomScale(nextScale) {
    zoomScale = clampZoomScale(nextScale);
    if (zoomScale === 1) {
      panX = 0;
      panY = 0;
      dragActive = false;
    } else {
      setPan(panX, panY);
    }
  }

  function toggleZoom() {
    setZoomScale(isZoomed ? 1 : VIEWER_ZOOM_SCALE);
  }

  function registerTap(clientX, clientY) {
    const now = Date.now();
    const doubleTap = isDoubleTap(lastTap, { time: now, x: clientX, y: clientY });
    lastTap = { time: now, x: clientX, y: clientY };
    return doubleTap;
  }

  function beginDrag(clientX, clientY) {
    if (!isZoomed) return;
    dragActive = true;
    dragStartX = clientX - panX;
    dragStartY = clientY - panY;
  }

  function updateDrag(clientX, clientY) {
    if (!dragActive) return;
    setPan(clientX - dragStartX, clientY - dragStartY);
  }

  function activateCompare() {
    if (!hasComparePreview) return;
    compareActive = true;
  }

  function deactivateCompare() {
    compareActive = false;
  }

  function releaseOutputUrl() {
    if (outputFullUrl) {
      URL.revokeObjectURL(outputFullUrl);
      recordStorageDiagnostics(globalThis, {
        type: "full-output-viewer-url-released",
        queueId: card?.queueId ?? null,
        trigger: "viewer-close",
      });
    }
    outputFullUrl = "";
  }

  async function hydrateOutput(queueId) {
    const run = ++hydrationRun;
    releaseOutputUrl();
    const outputBlob = await getQueueOutputBlob(queueId);
    if (!outputBlob || run !== hydrationRun) {
      return;
    }
    outputFullUrl = URL.createObjectURL(outputBlob);
    recordStorageDiagnostics(globalThis, {
      type: "full-output-hydrated-on-demand",
      queueId,
      artifactBytes: outputBlob.size,
      trigger: "viewer-open",
    });
  }

  function showIndex(nextIndex) {
    if (!Number.isInteger(nextIndex) || !cards[nextIndex] || nextIndex === index) return;
    index = nextIndex;
  }

  function showPrevious() {
    if (index <= 0) {
      triggerBounce("left");
      return;
    }
    showIndex(index - 1);
  }

  function showNext() {
    if (index >= cards.length - 1) {
      triggerBounce("right");
      return;
    }
    showIndex(index + 1);
  }

  async function scrollFilmstripToActive(activeIndex) {
    await tick();
    const activeItem = filmstripElement?.querySelector(
      `[data-testid="photo-viewer-filmstrip-item-${activeIndex}"]`,
    );
    if (!(activeItem instanceof HTMLElement)) return;
    const scrollIntoViewFn =
      typeof activeItem.scrollIntoView === "function"
        ? activeItem.scrollIntoView
        : typeof Element !== "undefined" && typeof Element.prototype.scrollIntoView === "function"
          ? Element.prototype.scrollIntoView
          : null;
    scrollIntoViewFn?.call(activeItem, { block: "nearest", inline: "center", behavior: "smooth" });
  }

  function clearTouchTracking() {
    touchStart = null;
    touchCurrent = null;
  }

  function handleTouchStart(event) {
    const touches = event?.touches;
    if (!touches?.length) return;
    if (touches.length >= 2) {
      const distance = touchDistance(touches);
      if (distance !== null) {
        pinchStartDistance = distance;
        pinchStartScale = zoomScale;
      }
      dragActive = false;
      clearTouchTracking();
      return;
    }
    const touch = touches[0];
    if (registerTap(touch.clientX, touch.clientY)) {
      toggleZoom();
      clearTouchTracking();
      return;
    }
    if (isZoomed) {
      beginDrag(touch.clientX, touch.clientY);
      return;
    }
    touchStart = { x: touch.clientX, y: touch.clientY };
    touchCurrent = { ...touchStart };
  }

  function handleTouchMove(event) {
    const touches = event?.touches;
    if (!touches?.length) return;
    if (touches.length >= 2) {
      const distance = touchDistance(touches);
      if (distance !== null && pinchStartDistance !== null) {
        setZoomScale(pinchStartScale * (distance / pinchStartDistance));
      }
      return;
    }
    const touch = touches[0];
    if (dragActive) {
      updateDrag(touch.clientX, touch.clientY);
      return;
    }
    touchCurrent = { x: touch.clientX, y: touch.clientY };
  }

  function handleTouchEnd(event) {
    if (pinchStartDistance !== null) {
      pinchStartDistance = null;
      pinchStartScale = zoomScale;
      if (!event?.touches?.length) {
        dragActive = false;
      }
      return;
    }
    if (dragActive) {
      dragActive = false;
      return;
    }
    if (!touchStart) return;
    const touch = event?.changedTouches?.[0];
    const end = {
      x: touch?.clientX ?? touchCurrent?.x ?? touchStart.x,
      y: touch?.clientY ?? touchCurrent?.y ?? touchStart.y,
    };
    const swipe = classifySwipe(touchStart, end);
    clearTouchTracking();
    if (swipe === "previous") showPrevious();
    if (swipe === "next") showNext();
  }

  function handleMouseDown(event) {
    if (!isZoomed) return;
    beginDrag(event.clientX, event.clientY);
  }

  function handleMouseMove(event) {
    if (wide) {
      chromeVisible = true;
      scheduleChromeHide();
    }
    if (!dragActive) return;
    updateDrag(event.clientX, event.clientY);
  }

  function handleMouseUp() {
    dragActive = false;
  }

  function handleMouseLeave() {
    handleMouseUp();
    if (wide) {
      clearChromeTimeout();
      chromeVisible = false;
    }
  }

  function handleChromeFocusIn() {
    if (!wide) return;
    chromeVisible = true;
    scheduleChromeHide();
  }

  function handleWindowKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      showPrevious();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      showNext();
    }
  }

  onDestroy(() => {
    hydrationRun += 1;
    releaseOutputUrl();
    clearBounceTimeout();
    clearChromeTimeout();
  });
</script>

<svelte:window on:keydown={handleWindowKeyDown} />

{#if card}
  <div
    class="photo-viewer-modal"
    data-testid="photo-viewer-modal"
    data-bounce={bounceDirection}
    data-zoomed={isZoomed ? "true" : "false"}
    data-desktop-chrome-visible={effectiveChromeVisible ? "true" : "false"}
    role="dialog"
    aria-modal="true"
    aria-label="Photo viewer"
    tabindex="-1"
    on:touchstart={handleTouchStart}
    on:touchmove={handleTouchMove}
    on:touchend={handleTouchEnd}
    on:mousedown={handleMouseDown}
    on:mousemove={handleMouseMove}
    on:mouseup={handleMouseUp}
    on:mouseleave={handleMouseLeave}
  >
    <div class="photo-viewer-stage">
      <img
        class="photo-viewer-image"
        data-testid="photo-viewer-image"
        data-preview-kind={previewKind}
        src={imageSrc}
        alt={card.previewAlt || ""}
        style={`max-width: calc(100vw - 1.5rem); max-height: calc(100vh - 1.5rem); transform: translate3d(${panX}px, ${panY}px, 0) scale(${zoomScale});`}
        on:dblclick={toggleZoom}
      />
    </div>
    {#if hasComparePreview}
      <button
        type="button"
        class="photo-viewer-compare"
        data-testid="photo-viewer-compare"
        aria-label="Hold to compare with source preview"
        aria-pressed={compareActive ? "true" : "false"}
        on:mousedown|stopPropagation={activateCompare}
        on:mouseup|stopPropagation={deactivateCompare}
        on:mouseleave|stopPropagation={deactivateCompare}
        on:touchstart|stopPropagation={activateCompare}
        on:touchend|stopPropagation={deactivateCompare}
        on:touchcancel|stopPropagation={deactivateCompare}
        on:blur={deactivateCompare}
      >
        Hold for original
      </button>
    {/if}
    {#if isZoomed}
      <button
        type="button"
        class="photo-viewer-reset"
        data-testid="photo-viewer-reset-zoom"
        aria-label="Reset zoom"
        on:click={resetTransform}
      >
        Reset zoom
      </button>
    {/if}
    {#if wide && cards.length > 1}
      <div
        class="photo-viewer-position"
        data-testid="photo-viewer-position"
        data-visible={effectiveChromeVisible ? "true" : "false"}
        aria-live="polite"
      >
        {index + 1} / {cards.length}
      </div>
      <button
        type="button"
        class="photo-viewer-nav photo-viewer-nav-prev"
        data-testid="photo-viewer-prev"
        data-visible={effectiveChromeVisible ? "true" : "false"}
        aria-label="Previous photo"
        disabled={index <= 0}
        on:focus={handleChromeFocusIn}
        on:click={showPrevious}
      >
        ‹
      </button>
      <button
        type="button"
        class="photo-viewer-nav photo-viewer-nav-next"
        data-testid="photo-viewer-next"
        data-visible={effectiveChromeVisible ? "true" : "false"}
        aria-label="Next photo"
        disabled={index >= cards.length - 1}
        on:focus={handleChromeFocusIn}
        on:click={showNext}
      >
        ›
      </button>
      <div
        class="photo-viewer-filmstrip"
        data-testid="photo-viewer-filmstrip"
        data-visible={effectiveChromeVisible ? "true" : "false"}
        bind:this={filmstripElement}
      >
        {#each cards as filmCard, cardIndex}
          <button
            type="button"
            class="photo-viewer-filmstrip-item"
            class:active={cardIndex === index}
            data-testid={`photo-viewer-filmstrip-item-${cardIndex}`}
            data-active={cardIndex === index ? "true" : "false"}
            aria-label={`View ${filmCard.filename}`}
            aria-current={cardIndex === index ? "true" : undefined}
            on:focus={handleChromeFocusIn}
            on:click={() => showIndex(cardIndex)}
          >
            <img src={filmCard.previewUrl} alt={filmCard.previewAlt} />
          </button>
        {/each}
      </div>
    {/if}
    <button
      type="button"
      class="photo-viewer-close"
      data-testid="photo-viewer-close"
      data-visible={effectiveChromeVisible ? "true" : "false"}
      aria-label="Close photo viewer"
      style="position: absolute; top: calc(env(safe-area-inset-top, 0px) + 0.5rem); right: calc(env(safe-area-inset-right, 0px) + 0.5rem);"
      on:focus={handleChromeFocusIn}
      on:click={onClose}
    >
      ×
    </button>
  </div>
{/if}

<style>
  .photo-viewer-modal {
    position: fixed;
    inset: 0;
    z-index: 40;
    background: rgba(0, 0, 0, 0.92);
    display: grid;
    place-items: center;
    touch-action: pan-y;
  }

  .photo-viewer-stage {
    width: 100%;
    height: 100%;
    display: grid;
    place-items: center;
    padding: 0.75rem;
    overflow: hidden;
  }

  .photo-viewer-image {
    display: block;
    width: auto;
    height: auto;
    max-width: calc(100vw - 1.5rem);
    max-height: calc(100vh - 1.5rem);
    object-fit: contain;
    transform-origin: center center;
    transition: transform 0.18s ease;
    user-select: none;
  }

  .photo-viewer-modal[data-zoomed="true"] .photo-viewer-image {
    cursor: grab;
  }

  .photo-viewer-compare,
  .photo-viewer-reset {
    position: absolute;
    left: max(0.75rem, env(safe-area-inset-left, 0px));
    border: 1px solid color-mix(in srgb, #fff 22%, transparent);
    background: color-mix(in srgb, #000 45%, transparent);
    color: #fff;
    border-radius: 12px;
    padding: 0.65rem 0.9rem;
    font: inherit;
    cursor: pointer;
    z-index: 2;
  }

  .photo-viewer-compare {
    bottom: max(0.75rem, env(safe-area-inset-bottom, 0px));
  }

  .photo-viewer-reset {
    bottom: max(3.9rem, calc(env(safe-area-inset-bottom, 0px) + 3.9rem));
  }

  .photo-viewer-nav {
    position: absolute;
    top: 50%;
    transform: translateY(-50%);
    width: 3rem;
    height: 3rem;
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, #fff 22%, transparent);
    background: color-mix(in srgb, #000 45%, transparent);
    color: #fff;
    font-size: 2rem;
    line-height: 1;
    display: grid;
    place-items: center;
    cursor: pointer;
    z-index: 2;
    opacity: 1;
    transition: opacity 0.18s ease;
  }

  .photo-viewer-nav:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .photo-viewer-nav-prev {
    left: 0.75rem;
  }

  .photo-viewer-nav-next {
    right: 0.75rem;
  }

  .photo-viewer-position {
    position: absolute;
    top: 0.75rem;
    left: 50%;
    transform: translateX(-50%);
    padding: 0.35rem 0.7rem;
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, #fff 18%, transparent);
    background: color-mix(in srgb, #000 48%, transparent);
    color: #fff;
    font-size: 0.95rem;
    line-height: 1;
    z-index: 2;
    opacity: 1;
    transition: opacity 0.18s ease;
  }

  .photo-viewer-filmstrip {
    position: absolute;
    left: 50%;
    bottom: 0.75rem;
    transform: translateX(-50%);
    display: flex;
    gap: 0.5rem;
    max-width: min(80vw, 56rem);
    padding: 0.5rem 0.75rem;
    border-radius: 12px;
    background: color-mix(in srgb, #000 52%, transparent);
    overflow-x: auto;
    z-index: 2;
    opacity: 1;
    transition: opacity 0.18s ease;
  }

  .photo-viewer-modal[data-desktop-chrome-visible="false"] .photo-viewer-nav,
  .photo-viewer-modal[data-desktop-chrome-visible="false"] .photo-viewer-position,
  .photo-viewer-modal[data-desktop-chrome-visible="false"] .photo-viewer-filmstrip,
  .photo-viewer-modal[data-desktop-chrome-visible="false"] .photo-viewer-close {
    opacity: 0.18;
  }

  .photo-viewer-filmstrip-item {
    width: 3.5rem;
    height: 3.5rem;
    padding: 0;
    border-radius: 0.9rem;
    border: 1px solid color-mix(in srgb, #fff 16%, transparent);
    overflow: hidden;
    background: color-mix(in srgb, #000 20%, transparent);
    cursor: pointer;
    flex: 0 0 auto;
  }

  .photo-viewer-filmstrip-item.active {
    border-color: color-mix(in srgb, #fff 70%, transparent);
    box-shadow: 0 0 0 2px color-mix(in srgb, #fff 24%, transparent);
  }

  .photo-viewer-filmstrip-item img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .photo-viewer-close {
    position: absolute;
    top: calc(env(safe-area-inset-top, 0px) + 0.5rem);
    right: calc(env(safe-area-inset-right, 0px) + 0.5rem);
    width: 44px;
    height: 44px;
    border-radius: 12px;
    border: 1px solid color-mix(in srgb, #fff 30%, transparent);
    background: color-mix(in srgb, #000 35%, transparent);
    color: #fff;
    font-size: 1.7rem;
    line-height: 1;
    cursor: pointer;
    display: grid;
    place-items: center;
    opacity: 1;
    transition: opacity 0.15s ease;
    z-index: 2;
  }

  .photo-viewer-modal[data-bounce="left"] .photo-viewer-stage {
    animation: photo-viewer-bounce-left 0.18s ease-out;
  }

  .photo-viewer-modal[data-bounce="right"] .photo-viewer-stage {
    animation: photo-viewer-bounce-right 0.18s ease-out;
  }

  @keyframes photo-viewer-bounce-left {
    35% {
      transform: translateX(24px);
    }
  }

  @keyframes photo-viewer-bounce-right {
    35% {
      transform: translateX(-24px);
    }
  }
</style>
