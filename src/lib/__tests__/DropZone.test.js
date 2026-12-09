/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import DropZone from '../DropZone.svelte';
import DropZoneHost from './fixtures/DropZoneHost.svelte';

function createMatchMedia(matchesDesktop) {
  return vi.fn().mockImplementation((query) => ({
    matches: query.includes('min-width: 1024px') ? matchesDesktop : false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

describe('DropZone - file eligibility helpers', () => {
  const ELIGIBLE_EXTENSIONS = [
    '.jpg',
    '.jpeg',
    '.png',
    '.webp',
    '.heic',
    '.heif',
    '.hif',
    '.tif',
    '.tiff',
  ];

  function isEligibleFile(fileName) {
    const lowerName = fileName.toLowerCase();
    return ELIGIBLE_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  }

  function getMimeType(fileName) {
    const ext = fileName.toLowerCase().split('.').pop();
    const mimeTypes = {
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
      heic: 'image/heic',
      heif: 'image/heif',
      hif: 'image/heif',
      tif: 'image/tiff',
      tiff: 'image/tiff',
    };
    return mimeTypes[ext] || 'application/octet-stream';
  }

  it('accepts supported extensions, including uppercase names', () => {
    expect(isEligibleFile('test.jpg')).toBe(true);
    expect(isEligibleFile('test.PNG')).toBe(true);
    expect(isEligibleFile('test.HEIC')).toBe(true);
    expect(isEligibleFile('test.HIF')).toBe(true);
    expect(isEligibleFile('test.pdf')).toBe(false);
  });

  it('maps known MIME types and falls back for unknown types', () => {
    expect(getMimeType('test.jpg')).toBe('image/jpeg');
    expect(getMimeType('test.heif')).toBe('image/heif');
    expect(getMimeType('test.hif')).toBe('image/heif');
    expect(getMimeType('test.unknown')).toBe('application/octet-stream');
  });
});

describe('DropZone - touch-first UI and fallbacks', () => {
  it('renders one large add target that names the supported formats', () => {
    render(DropZone);

    expect(screen.getByTestId('upload-drop-zone')).toBeTruthy();
    const target = screen.getByRole('button', { name: /add images/i });
    expect(target).toHaveAccessibleDescription('HEIC, JPEG, PNG, TIFF, WebP');
  });

  it('opens the file picker from the add target', async () => {
    render(DropZone);
    const input = document.getElementById('file-upload');
    const click = vi.spyOn(input, 'click');
    await fireEvent.click(screen.getByRole('button', { name: /add images/i }));
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('renders a small drop strip in hint mode', () => {
    render(DropZone, { props: { variant: 'hint', inputId: 'hint-input' } });
    expect(screen.getByRole('button', { name: /drop images here/i })).toBeTruthy();
    expect(document.getElementById('hint-input')).toBeTruthy();
  });

  it('filters unsupported files when DataTransfer.items API is unavailable', async () => {
    const received = vi.fn();
    render(DropZoneHost, { props: { onFiles: received } });

    const dropZone = screen.getByTestId('upload-drop-zone');
    const eligible = new File(['ok'], 'photo.jpg', { type: 'image/jpeg' });
    const ineligible = new File(['bad'], 'notes.txt', { type: 'text/plain' });

    await fireEvent.drop(dropZone, {
      dataTransfer: {
        items: null,
        files: [eligible, ineligible],
      },
    });

    await waitFor(() => {
      expect(received).toHaveBeenCalledTimes(1);
    });

    const [[filteredFiles]] = received.mock.calls;
    expect(filteredFiles).toHaveLength(1);
    expect(filteredFiles[0].name).toBe('photo.jpg');
  });

  it('dispatches selected files from file input changes', async () => {
    const received = vi.fn();
    render(DropZoneHost, { props: { onFiles: received } });

    const input = document.getElementById('file-upload');
    const file = new File(['ok'], 'picked.jpg', { type: 'image/jpeg' });

    await fireEvent.change(input, {
      target: { files: [file] },
    });

    await waitFor(() => {
      expect(received).toHaveBeenCalledTimes(1);
    });

    const [[files]] = received.mock.calls;
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe('picked.jpg');
  });

  it('disables multiple selection and trims input files to one when constrained', async () => {
    const received = vi.fn();
    render(DropZoneHost, {
      props: {
        onFiles: received,
        allowMultiple: false,
      },
    });

    const input = document.getElementById('file-upload');
    expect(input).not.toHaveAttribute('multiple');

    await fireEvent.change(input, {
      target: {
        files: [
          new File(['one'], 'picked-1.jpg', { type: 'image/jpeg' }),
          new File(['two'], 'picked-2.jpg', { type: 'image/jpeg' }),
        ],
      },
    });

    await waitFor(() => {
      expect(received).toHaveBeenCalledTimes(1);
    });

    const [[files]] = received.mock.calls;
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe('picked-1.jpg');
  });

  it('uses getAsFileSystemHandle when available and avoids eager file materialization', async () => {
    const received = vi.fn();
    render(DropZoneHost, { props: { onFiles: received } });

    const dropZone = screen.getByTestId('upload-drop-zone');
    const file = new File(['ok'], 'photo.jpg', { type: 'image/jpeg' });
    const arrayBufferSpy = vi.spyOn(file, 'arrayBuffer');

    await fireEvent.drop(dropZone, {
      dataTransfer: {
        items: [
          {
            kind: 'file',
            getAsFileSystemHandle: vi.fn(async () => ({
              kind: 'file',
              getFile: vi.fn(async () => file),
            })),
          },
        ],
      },
    });

    await waitFor(() => {
      expect(received).toHaveBeenCalledTimes(1);
    });

    const [[files]] = received.mock.calls;
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe('photo.jpg');
    expect(arrayBufferSpy).not.toHaveBeenCalled();
  });

  it('recursively reads directory handles from getAsFileSystemHandle and filters unsupported files', async () => {
    const received = vi.fn();
    render(DropZoneHost, { props: { onFiles: received } });

    const dropZone = screen.getByTestId('upload-drop-zone');
    const nestedImage = new File(['image'], 'nested.jpg', { type: 'image/jpeg' });
    const nestedText = new File(['text'], 'note.txt', { type: 'text/plain' });

    const directoryHandle = {
      kind: 'directory',
      async *values() {
        yield {
          kind: 'file',
          getFile: async () => nestedImage,
        };
        yield {
          kind: 'file',
          getFile: async () => nestedText,
        };
      },
    };

    await fireEvent.drop(dropZone, {
      dataTransfer: {
        items: [
          {
            kind: 'file',
            getAsFileSystemHandle: vi.fn(async () => directoryHandle),
          },
        ],
      },
    });

    await waitFor(() => {
      expect(received).toHaveBeenCalledTimes(1);
    });

    const [[files]] = received.mock.calls;
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe('nested.jpg');
  });

  it('trims dropped files to one when constrained', async () => {
    const received = vi.fn();
    render(DropZoneHost, {
      props: {
        onFiles: received,
        allowMultiple: false,
      },
    });

    const dropZone = screen.getByTestId('upload-drop-zone');
    const first = new File(['first'], 'first.jpg', { type: 'image/jpeg' });
    const second = new File(['second'], 'second.jpg', { type: 'image/jpeg' });

    await fireEvent.drop(dropZone, {
      dataTransfer: {
        items: null,
        files: [first, second],
      },
    });

    await waitFor(() => {
      expect(received).toHaveBeenCalledTimes(1);
    });

    const [[files]] = received.mock.calls;
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe('first.jpg');
  });
});
