/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import { runHeicFixtureProbe } from './gain-map-real-fixture.test-utils';

describe('Gain Map Extraction (Real Files) - Spatial HEIC Preserved', () => {
  it('extracts the spatial HEIC gain map and not the stereoscopic pair', async () => {
    const probe = await runHeicFixtureProbe('test_hdr_heif_spatial_gainmap.HEIC', false);
    const isSameSize = probe.gainMapWidth === probe.sdrWidth && probe.gainMapHeight === probe.sdrHeight;
    const isStereoPair = !probe.isMonochrome && isSameSize;

    expect(probe.kind).toBe('preserved');
    expect(probe.isMonochrome).toBe(true);
    expect(isStereoPair).toBe(false);
    expect(probe.gainMapWidth).toBeLessThanOrEqual(probe.sdrWidth ?? 0);
    expect(probe.gainMapHeight).toBeLessThanOrEqual(probe.sdrHeight ?? 0);
  }, 30000);
});
