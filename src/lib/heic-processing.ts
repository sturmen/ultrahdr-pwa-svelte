import {
    extractHdrGainMapHeadroomFromBuffer,
    parseHdrGainMapMetadataFromBuffer,
} from './gain-map-metadata.js';
import { processHeifHdr } from './heif-hdr-processing.js';
import { decodeHeifGainMap, decodeHeifPreview, decodeHeifPrimary } from './heif-decode.ts';
import type { DecodedRasterImage, HdrIntentHeifResult, PreservedHeifResult } from './processing-types.ts';

type HeicProcessOptions = {
    quality?: number;
    discardGainMap?: boolean;
};

type HeicProcessResult = DecodedRasterImage | HdrIntentHeifResult | PreservedHeifResult;

function findNclxColorInfo(bytes: Uint8Array): { primaries: number; transfer: number } | null {
    if (!(bytes instanceof Uint8Array) || bytes.length < 12) {
        return null;
    }
    for (let i = 0; i <= bytes.length - 11; i++) {
        if (
            bytes[i] === 0x6e && bytes[i + 1] === 0x63 &&
            bytes[i + 2] === 0x6c && bytes[i + 3] === 0x78
        ) {
            return {
                primaries: (bytes[i + 4] << 8) | bytes[i + 5],
                transfer: (bytes[i + 6] << 8) | bytes[i + 7],
            };
        }
    }
    return null;
}

function isSupportedRawHdrHeif(bytes: Uint8Array): boolean {
    const nclx = findNclxColorInfo(bytes);
    return !!nclx && nclx.primaries === 9 && (nclx.transfer === 16 || nclx.transfer === 18);
}

export async function processHeic(
    file: File,
    options: HeicProcessOptions = { quality: 0.95, discardGainMap: false },
): Promise<HeicProcessResult> {
    console.log('[HEIC] Processing HEIC file:', file.name);
    const sourceBytes = new Uint8Array(await file.arrayBuffer());

    if (!options.discardGainMap) {
        const gainMap = await decodeHeifGainMap(sourceBytes);
        if (gainMap) {
            console.log(`[HEIC] Extracted native gain map: ${gainMap.width}x${gainMap.height}`);
            return {
                sdr: await decodeHeifPrimary(sourceBytes),
                gainMap,
                gainMapMetadata: parseHdrGainMapMetadataFromBuffer(sourceBytes),
                gainMapHeadroom: extractHdrGainMapHeadroomFromBuffer(sourceBytes),
                name: file.name,
            };
        }
        console.log('[HEIC] No native gain map found.');
    } else {
        console.log('[HEIC] Gain map extraction skipped (discardGainMap=true)');
    }

    if (isSupportedRawHdrHeif(sourceBytes)) {
        console.log('[HEIC] HDR metadata detected. Routing through raw HDR intent pipeline.');
        return processHeifHdr(file);
    }

    console.log('[HEIC] Falling back to generated gain map');
    return decodeHeifPrimary(sourceBytes);
}

export async function decodeHeifPreviewImage(file: File): Promise<DecodedRasterImage> {
    return decodeHeifPreview(new Uint8Array(await file.arrayBuffer()));
}
