/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/svelte';
import { finishedItemCount, itemState } from './helpers/editor-queries.ts';
import ImageProcessor from '../ImageProcessor.svelte';

const DESKTOP_CHROME =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';

const runtimeProcessMock = vi.fn();

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
}

function noMediaFeatures() {
  return vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

function makeFiles(count = 1) {
  return Array.from({ length: count }, (_, index) =>
    new File([`file-${index}`], `photo-${index}.jpg`, { type: 'image/jpeg' }),
  );
}

function renderProcessor(files: File[]) {
  return render(ImageProcessor, {
    props: {
      files,
      runtime: {
        process: runtimeProcessMock,
        subscribe: vi.fn(() => () => {}),
        getSnapshot: vi.fn(() => ({ status: 'idle', runtime: null, error: null, progress: null })),
        initialize: vi.fn(async () => ({ ready: true })),
        dispose: vi.fn(async () => {}),
      },
    },
  });
}

describe('ImageProcessor editor flows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    runtimeProcessMock.mockReset();
    runtimeProcessMock.mockImplementation(async () => new Blob(['out'], { type: 'image/jpeg' }));
    window.matchMedia = noMediaFeatures();
    window.localStorage?.clear?.();
    Object.defineProperty(window.navigator, 'userAgent', { configurable: true, value: DESKTOP_CHROME });
    Element.prototype.scrollIntoView = vi.fn();
    setViewportWidth(1280);
  });

  it('re-flows live between layouts and keeps the selection and divider', async () => {
    renderProcessor(makeFiles(2));
    await waitFor(() => expect(finishedItemCount()).toBe(2));
    const shell = screen.getByTestId('editor-shell');
    expect(shell).toHaveAttribute('data-layout', 'expanded');

    await fireEvent.click(screen.getByTestId('queue-item-1'));
    const divider = screen.getByTestId('compare-divider');
    await fireEvent.keyDown(divider, { key: 'ArrowLeft' });
    await fireEvent.keyDown(divider, { key: 'ArrowLeft' });
    expect(divider).toHaveAttribute('aria-valuenow', '40');

    for (const [width, layout] of [[820, 'medium'], [390, 'compact'], [1280, 'expanded']] as const) {
      setViewportWidth(width);
      window.dispatchEvent(new Event('resize'));
      await waitFor(() => expect(shell).toHaveAttribute('data-layout', layout));
      expect(screen.getByTestId('queue-item-1')).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByTestId('compare-divider')).toHaveAttribute('aria-valuenow', '40');
      expect(screen.getByTestId('preview-caption')).toHaveTextContent('photo-1.jpg');
    }
  });

  it('moves the selection with arrow keys and removes the focused item with Delete', async () => {
    renderProcessor(makeFiles(3));
    await waitFor(() => expect(finishedItemCount()).toBe(3));

    const first = screen.getByTestId('queue-item-0');
    expect(first).toHaveAttribute('aria-selected', 'true');
    await fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(screen.getByTestId('queue-item-1')).toHaveAttribute('aria-selected', 'true');
    await fireEvent.keyDown(screen.getByTestId('queue-item-1'), { key: 'End' });
    expect(screen.getByTestId('queue-item-2')).toHaveAttribute('aria-selected', 'true');

    await fireEvent.keyDown(screen.getByTestId('queue-item-2'), { key: 'Delete' });
    await waitFor(() => expect(screen.queryByTestId('queue-item-2')).not.toBeInTheDocument());
    expect(screen.getByTestId('queue-item-1')).toHaveAttribute('aria-selected', 'true');
  });

  it('offers Remove, Copy details and Retry for a failed item and names the finished count to save', async () => {
    runtimeProcessMock
      .mockImplementationOnce(async () => new Blob(['out'], { type: 'image/jpeg' }))
      .mockImplementationOnce(async () => {
        throw new Error('Unsupported file');
      });
    renderProcessor(makeFiles(2));

    await waitFor(() => expect(itemState(1)).toBe('failed'));
    expect(screen.getByTestId('save-all')).toHaveTextContent('Save 1 finished');
    expect(screen.getByTestId('queue-subtitle')).toHaveTextContent(/1 failed/i);

    await fireEvent.click(screen.getByTestId('queue-item-1'));
    const panel = screen.getByTestId('failed-item-panel');
    expect(within(panel).getByTestId('failed-item-reason')).toHaveTextContent('photo-1.jpg');
    expect(within(panel).getByRole('button', { name: 'Remove' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Copy details' })).toBeInTheDocument();

    await fireEvent.click(within(panel).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(runtimeProcessMock).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(itemState(1)).toBe('ready'));
    expect(screen.getByTestId('save-all')).toHaveTextContent('Save all');
  });

  it('opens Adjust as a sheet in compact while the image stays visible', async () => {
    setViewportWidth(390);
    renderProcessor(makeFiles(1));
    await waitFor(() => expect(finishedItemCount()).toBe(1));

    await fireEvent.click(screen.getByTestId('open-adjust'));
    const shell = screen.getByTestId('editor-shell');
    expect(shell).toHaveAttribute('data-adjust-open', 'true');
    expect(screen.getByTestId('compare-divider')).toBeInTheDocument();
    const region = screen.getByTestId('adjust-region');
    expect(within(region).getByRole('heading', { name: 'Adjust' })).toBeInTheDocument();

    await fireEvent.click(within(region).getByRole('button', { name: 'Done' }));
    expect(shell).toHaveAttribute('data-adjust-open', 'false');
  });

  it('applies Settings and Adjust values to the next conversion', async () => {
    renderProcessor(makeFiles(1));
    await waitFor(() => expect(finishedItemCount()).toBe(1));

    await fireEvent.click(screen.getByTestId('quality-medium'));
    await fireEvent.click(screen.getByTestId('open-settings'));
    const settings = screen.getByTestId('advanced-settings');
    await fireEvent.click(within(settings).getByRole('switch', { name: 'Strip EXIF metadata' }));
    expect(screen.getByTestId('settings-quality')).toHaveValue('0.75');
    await fireEvent.click(within(settings).getByRole('button', { name: 'Done' }));

    await fireEvent.click(await screen.findByRole('button', { name: /^reprocess$/i }));
    await waitFor(() => expect(runtimeProcessMock).toHaveBeenCalledTimes(2));
    const options = runtimeProcessMock.mock.calls[1][1];
    expect(options.quality).toBe(0.75);
    expect(options.stripExif).toBe(true);
  });
});
