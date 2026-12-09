import { describe, expect, it } from 'vitest';
import { readGainMapHeadroomLog2 } from '../../../tests/e2e/gain-map-headroom.ts';

const ISO_TAG = 'urn:iso:std:iso:ts:21496:-1\0';

function u32(value: number): number[] {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function segment(marker: number, payload: number[]): number[] {
  const length = payload.length + 2;
  return [0xff, marker, (length >> 8) & 0xff, length & 0xff, ...payload];
}

function jpeg(...segments: number[][]): Buffer {
  return Buffer.from([0xff, 0xd8, ...segments.flat(), 0xff, 0xd9]);
}

function isoGainMapPayload(altNumerator: number, altDenominator: number): number[] {
  const tag = [...Buffer.from(ISO_TAG, 'latin1')];
  return [
    ...tag,
    0, 0, 0, 0, // minimum version, writer version
    0x00, // single channel
    ...u32(0), ...u32(1), // base headroom 0
    ...u32(altNumerator), ...u32(altDenominator),
    ...Array.from({ length: 5 }, () => [...u32(0), ...u32(1)]).flat(),
  ];
}

function xmpSegment(xml: string): number[] {
  return segment(0xe1, [...Buffer.from(`http://ns.adobe.com/xap/1.0/\0${xml}`, 'latin1')]);
}

describe('readGainMapHeadroomLog2', () => {
  it('reads the alternate headroom from an ISO 21496-1 gain map segment', () => {
    const file = jpeg(segment(0xe2, isoGainMapPayload(97, 64)));
    expect(readGainMapHeadroomLog2(file)).toBeCloseTo(97 / 64, 9);
  });

  it('ignores the version-only ISO segment of a primary image', () => {
    const versionOnly = segment(0xe2, [...Buffer.from(ISO_TAG, 'latin1'), 0, 0, 0, 0]);
    expect(() => readGainMapHeadroomLog2(jpeg(versionOnly))).toThrow(/headroom/i);
  });

  it('reads hdrgm:HDRCapacityMax written as an XMP attribute', () => {
    const file = jpeg(xmpSegment('<rdf:Description hdrgm:HDRCapacityMax="1.5"/>'));
    expect(readGainMapHeadroomLog2(file)).toBe(1.5);
  });

  it('reads hdrgm:HDRCapacityMax written as an XMP element', () => {
    const file = jpeg(xmpSegment('<hdrgm:HDRCapacityMax>2.25</hdrgm:HDRCapacityMax>'));
    expect(readGainMapHeadroomLog2(file)).toBe(2.25);
  });

  it('throws when neither ISO nor XMP headroom is present', () => {
    expect(() => readGainMapHeadroomLog2(jpeg())).toThrow(/headroom/i);
  });
});
