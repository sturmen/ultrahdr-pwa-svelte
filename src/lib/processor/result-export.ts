import { recordRuntimeDiagnostics } from '../diagnostics-events.ts';
import {
  buildShareFilesFromStorage,
  getSelectedResults,
  loadSelectedResultBlobs,
  type ResultRecord,
} from '../result-management.ts';

type JSZipConstructor = typeof import('jszip').default;

export interface ResultExporterDeps {
  loadResultBlob: (queueId: number) => Promise<Blob | null>;
  notify: (message: string) => void;
}

/** Saves finished outputs as downloads, a zip, or through the Web Share API. */
export interface ResultExporter {
  /** Resolves true when the export finished and its sheet can close. */
  download: (results: ResultRecord[], selectedIds: Set<number>, asZip: boolean) => Promise<boolean>;
  share: (results: ResultRecord[], selectedIds: Set<number>) => Promise<boolean>;
}

const SHARE_TITLE = 'UltraHDR Images';
const SHARE_TEXT = 'Processed with MakeBetterJPEGs.com';

export function outputFilenameFor(originalName: string): string {
  return `ultrahdr-${originalName.replace(/\.[^/.]+$/, '')}.jpg`;
}

export function batchZipFilename(now: Date): string {
  const timestamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `ultrahdr-batch-${timestamp}.zip`;
}

function triggerDownload(blob: Blob, filename: string): void {
  const anchor = document.createElement('a');
  const url = URL.createObjectURL(blob);
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function createZipRuntimeLoader(): (operation: string) => Promise<JSZipConstructor> {
  let pending: Promise<JSZipConstructor> | null = null;
  return (operation) => {
    if (!pending) {
      recordRuntimeDiagnostics(globalThis, { type: 'zip-runtime-load-started', operation });
      pending = import('jszip')
        .then((module) => {
          recordRuntimeDiagnostics(globalThis, { type: 'zip-runtime-load-completed', operation });
          return module.default;
        })
        .catch((error: unknown) => {
          pending = null;
          recordRuntimeDiagnostics(globalThis, {
            type: 'zip-runtime-load-failed',
            operation,
            message: error instanceof Error ? error.message : String(error),
          });
          throw error;
        });
    }
    return pending;
  };
}

export function createResultExporter(deps: ResultExporterDeps): ResultExporter {
  const loadZipRuntime = createZipRuntimeLoader();

  async function buildZipBlob(
    results: ResultRecord[],
    selectedIds: Set<number>,
    operation: string,
  ): Promise<Blob> {
    const loaded = await loadSelectedResultBlobs(results, selectedIds, {
      loadResultBlob: deps.loadResultBlob,
    });
    const JSZip = await loadZipRuntime(operation);
    const zip = new JSZip();
    for (const { result, blob } of loaded) {
      zip.file(outputFilenameFor(result.originalName), blob);
    }
    return zip.generateAsync({ type: 'blob' });
  }

  async function downloadOne(result: ResultRecord): Promise<void> {
    const blob = await deps.loadResultBlob(result.queueId);
    if (!blob) {
      deps.notify('Stored output is unavailable. Reprocess the image to export it.');
      return;
    }
    triggerDownload(blob, outputFilenameFor(result.originalName));
  }

  async function download(
    results: ResultRecord[],
    selectedIds: Set<number>,
    asZip: boolean,
  ): Promise<boolean> {
    const selected = getSelectedResults(results, selectedIds);
    if (selected.length === 0) {
      return false;
    }
    if (selected.length === 1 || !asZip) {
      await Promise.all(selected.map((result) => downloadOne(result)));
      return true;
    }
    let content: Blob;
    try {
      content = await buildZipBlob(results, selectedIds, 'download-selected-zip');
    } catch (error) {
      console.error('Error preparing zip download:', error);
      deps.notify('Zip export is unavailable. Download files separately or retry.');
      return false;
    }
    triggerDownload(content, batchZipFilename(new Date()));
    return true;
  }

  async function tryShare(files: File[]): Promise<boolean> {
    if (!navigator.canShare || !navigator.canShare({ files })) {
      return false;
    }
    await navigator.share({ files, title: SHARE_TITLE, text: SHARE_TEXT });
    return true;
  }

  async function share(results: ResultRecord[], selectedIds: Set<number>): Promise<boolean> {
    const selected = getSelectedResults(results, selectedIds);
    if (selected.length === 0) {
      return false;
    }
    try {
      const files = await buildShareFilesFromStorage(results, selectedIds, {
        loadResultBlob: deps.loadResultBlob,
      });
      if (await tryShare(files)) {
        return true;
      }
      if (navigator.canShare && selected.length > 1) {
        const now = new Date();
        const zipBlob = await buildZipBlob(results, selectedIds, 'share-selected-zip');
        const zipFile = new File([zipBlob], batchZipFilename(now), { type: 'application/zip' });
        if (await tryShare([zipFile])) {
          return true;
        }
      }
      const downloaded = await download(results, selectedIds, true);
      deps.notify('Direct sharing is unavailable. Download started instead.');
      return downloaded;
    } catch (error) {
      console.error('Error sharing:', error);
      if ((error as Error)?.name === 'AbortError') {
        return false;
      }
      const downloaded = await download(results, selectedIds, true);
      deps.notify(`Share failed. Download started instead (${(error as Error)?.message}).`);
      return downloaded;
    }
  }

  return { download, share };
}
