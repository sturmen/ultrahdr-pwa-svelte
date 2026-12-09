import { beforeEach, describe, expect, it, vi } from 'vitest';

const zipMocks = vi.hoisted(() => ({ files: [] as string[], fail: false }));

vi.mock('jszip', () => ({
  default: class {
    file(name: string) {
      zipMocks.files.push(name);
    }
    async generateAsync() {
      if (zipMocks.fail) throw new Error('zip failed');
      return new Blob(['zip']);
    }
  },
}));

import {
  batchZipFilename,
  createResultExporter,
  outputFilenameFor,
} from '../processor/result-export.ts';
import { getRecordedDiagnosticsEvents } from '../diagnostics-events.ts';

const results = [
  { originalName: 'a.heic', queueId: 1, size: 1, index: 1 },
  { originalName: 'b.jpg', queueId: 2, size: 1, index: 2 },
];

function setup(overrides: Record<string, unknown> = {}) {
  const notify = vi.fn();
  const clicked: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push(this.download);
  });
  const exporter = createResultExporter({
    loadResultBlob: async (id: number) => (id === 99 ? null : new Blob([String(id)])),
    notify,
    ...overrides,
  });
  return { exporter, notify, clicked };
}

describe('result export', () => {
  beforeEach(() => {
    zipMocks.files = [];
    zipMocks.fail = false;
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
  });

  it('names outputs after their source', () => {
    expect(outputFilenameFor('IMG_1.HEIC')).toBe('ultrahdr-IMG_1.jpg');
    expect(batchZipFilename(new Date('2026-01-02T03:04:05.678Z'))).toBe(
      'ultrahdr-batch-2026-01-02T03-04-05.zip',
    );
  });

  it('downloads a single result directly', async () => {
    const { exporter, clicked } = setup();
    await expect(exporter.download(results, new Set([1]), false)).resolves.toBe(true);
    expect(clicked).toEqual(['ultrahdr-a.jpg']);
  });

  it('downloads separate files or one zip for several results', async () => {
    const { exporter, clicked } = setup();
    await exporter.download(results, new Set([1, 2]), false);
    expect(clicked).toEqual(['ultrahdr-a.jpg', 'ultrahdr-b.jpg']);
    clicked.length = 0;
    await exporter.download(results, new Set([1, 2]), true);
    expect(zipMocks.files).toEqual(['ultrahdr-a.jpg', 'ultrahdr-b.jpg']);
    expect(clicked[0]).toMatch(/^ultrahdr-batch-.*\.zip$/);
    expect(
      getRecordedDiagnosticsEvents(globalThis).some(
        (event) => event.name === 'zip-runtime-load-completed',
      ),
    ).toBe(true);
  });

  it('does nothing without a selection', async () => {
    const { exporter, clicked } = setup();
    await expect(exporter.download(results, new Set(), true)).resolves.toBe(false);
    expect(clicked).toEqual([]);
  });

  it('reports a missing stored output', async () => {
    const { exporter, notify } = setup();
    await exporter.download([{ originalName: 'x.jpg', queueId: 99, size: 1, index: 99 }], new Set([99]), false);
    expect(notify).toHaveBeenCalledWith('Stored output is unavailable. Reprocess the image to export it.');
  });

  it('keeps the sheet open and reports when zipping fails', async () => {
    zipMocks.fail = true;
    const { exporter, notify } = setup();
    await expect(exporter.download(results, new Set([1, 2]), true)).resolves.toBe(false);
    expect(notify).toHaveBeenCalledWith('Zip export is unavailable. Download files separately or retry.');
  });

  it('shares files when the platform can share them', async () => {
    const share = vi.fn(async () => {});
    Object.assign(navigator, { canShare: () => true, share });
    const { exporter } = setup();
    await expect(exporter.share(results, new Set([1]))).resolves.toBe(true);
    expect(share).toHaveBeenCalledTimes(1);
    Object.assign(navigator, { canShare: undefined, share: undefined });
  });

  it('falls back to a zip download when sharing is unavailable', async () => {
    const { exporter, notify, clicked } = setup();
    await exporter.share(results, new Set([1, 2]));
    expect(clicked[0]).toMatch(/\.zip$/);
    expect(notify).toHaveBeenCalledWith('Direct sharing is unavailable. Download started instead.');
  });
});
