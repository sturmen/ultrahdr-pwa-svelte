const ISO_TAG = 'urn:iso:std:iso:ts:21496:-1\0';
const XMP_TAG = 'http://ns.adobe.com/xap/1.0/\0';
// min/writer version (4) + flags (1) + base and alternate headroom (16)
const ISO_GAIN_MAP_HEADER_BYTES = 21;

function segments(jpeg: Uint8Array): Array<{ marker: number; payload: Buffer }> {
  const bytes = Buffer.from(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength);
  const found: Array<{ marker: number; payload: Buffer }> = [];
  let offset = 2;
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1] as number;
    if (marker === 0xda || marker === 0xd9) {
      break;
    }
    const length = bytes.readUInt16BE(offset + 2);
    found.push({ marker, payload: bytes.subarray(offset + 4, offset + 2 + length) });
    offset += 2 + length;
  }
  return found;
}

function readIsoAlternateHeadroomLog2(payload: Buffer): number | null {
  const tag = Buffer.from(ISO_TAG, 'latin1');
  if (!payload.subarray(0, tag.length).equals(tag)) {
    return null;
  }
  const body = payload.subarray(tag.length);
  if (body.length < ISO_GAIN_MAP_HEADER_BYTES) {
    return null;
  }
  const denominator = body.readUInt32BE(17);
  return denominator === 0 ? null : body.readUInt32BE(13) / denominator;
}

function readXmpCapacityMax(payload: Buffer): number | null {
  const text = payload.toString('latin1');
  if (!text.startsWith(XMP_TAG)) {
    return null;
  }
  const match = text.match(/hdrgm:HDRCapacityMax(?:="|>)\s*([0-9.+\-eE]+)/i);
  return match ? Number.parseFloat(match[1] as string) : null;
}

/**
 * Reads the gain map's log2 alternate (HDR) headroom from a gain-map JPEG.
 * Writers emit either ISO 21496-1 binary metadata (APP2) or Adobe hdrgm XMP.
 */
export function readGainMapHeadroomLog2(gainMapJpeg: Uint8Array): number {
  for (const { marker, payload } of segments(gainMapJpeg)) {
    const value = marker === 0xe2 ? readIsoAlternateHeadroomLog2(payload) : marker === 0xe1 ? readXmpCapacityMax(payload) : null;
    if (value !== null && Number.isFinite(value)) {
      return value;
    }
  }
  throw new Error('Failed to find gain map headroom (ISO 21496-1 or hdrgm:HDRCapacityMax) in output gain map');
}
