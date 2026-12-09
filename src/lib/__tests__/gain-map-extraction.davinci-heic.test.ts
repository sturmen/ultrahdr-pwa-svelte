/**
 * @vitest-environment jsdom
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { installEngineFetchMock, installRealFixtureConsoleSpies } from './gain-map-real-fixture.test-utils';

let restoreSpies: () => void;
let restoreFetchMock: () => void;
const consoleErrorSpy = vi.fn();
let originalConsoleError: typeof console.error;

beforeAll(() => {
    restoreSpies = installRealFixtureConsoleSpies();
    restoreFetchMock = installEngineFetchMock();
    originalConsoleError = console.error;
    console.error = vi.fn((...args: unknown[]) => {
        consoleErrorSpy(...args);
        originalConsoleError(...args);
    });
});

afterAll(() => {
    console.error = originalConsoleError;
    restoreFetchMock?.();
    restoreSpies?.();
});

function loadHeicFixture(filename: string): File {
    const filePath = path.resolve(process.cwd(), 'fixtures', filename);
    const bytes = fs.readFileSync(filePath);
    const file = new File([bytes], filename, { type: 'image/heic' });
    if (!file.arrayBuffer) {
        (file as unknown as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer = async () =>
            bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    }
    return file;
}

describe('HDR Intent Extraction (Real Files) - DaVinci Resolve HEIC', () => {
    it('decodes the 12000x8000 Rec.2020 HEIF into an HDR intent capped at the long-edge limit', async () => {
        const { processHeifHdr } = await import('../heif-hdr-processing.ts');
        const { getRecordedDiagnosticsEvents, DIAGNOSTICS_EVENT_NAMES } = await import('../diagnostics-events.ts');
        const file = loadHeicFixture('test_hdr_heif_davinci_resolve.heic');

        const { hdrIntent } = await processHeifHdr(file);
        expect([hdrIntent.format, hdrIntent.cg, hdrIntent.width, hdrIntent.height, hdrIntent.strideBytes])
            .toEqual(['rgba1010102', 'bt2100', 8192, 5461, 8192 * 4]);
        expect(['pq', 'hlg']).toContain(hdrIntent.ct);
        expect(hdrIntent.data.byteLength).toBe(8192 * 5461 * 4);

        const events = getRecordedDiagnosticsEvents(globalThis);
        const downscaled = events.find(
            (event) => event.name === DIAGNOSTICS_EVENT_NAMES.processingMemory.hdrIntentDownscaled,
        );
        expect(downscaled?.context).toMatchObject({
            source: 'heif', sourceWidth: 12000, sourceHeight: 8000, targetWidth: 8192, targetHeight: 5461,
        });
        expect(events.some((event) => event.name === DIAGNOSTICS_EVENT_NAMES.processingMemory.hdrIntentDecodeFailed))
            .toBe(false);
        expect(consoleErrorSpy).not.toHaveBeenCalled();
    }, 120000);
});
