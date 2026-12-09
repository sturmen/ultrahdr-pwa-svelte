import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import packageJson from '../package.json';
import { MAKEBETTERJPEGS_SCRIPT_ASSET, MAKEBETTERJPEGS_WASM_ASSET } from '../src/lib/runtime-asset-definitions.ts';

describe('makebetterjpegs local dependency', () => {
  it('declares the dependency and builds it before fingerprinting the app assets', () => {
    expect(packageJson.dependencies).toHaveProperty('@makebetterjpegs/engine', 'file:engine');
    expect(packageJson.scripts.build).toMatch(/^npm run build:engine && npm run build:app-version/);
  });

  it('stages path dependencies required by the upstream Cargo workspace', () => {
    const buildScript = fs.readFileSync('scripts/build-makebetterjpegs.ts', 'utf8');
    expect(buildScript).toMatch(/'third_party'/);
    expect(buildScript).toMatch(/ULTRAHDR_SRC_DIR/);
  });

  it('builds the in-wasm HEIF decoder with the upstream size profile and toolchain', () => {
    const buildScript = fs.readFileSync('scripts/build-makebetterjpegs.ts', 'utf8');
    expect(buildScript).not.toMatch(/--no-default-features/);
    expect(buildScript).toMatch(/\.vcpkg\/installed-wasm/);
    expect(buildScript).toMatch(/'wasm-release'/);
    expect(buildScript).toMatch(/--remove-name-section/);
    expect(buildScript).toMatch(/'rust-toolchain\.toml'/);
  });

  it('has real offline bundle artifacts with source provenance', () => {
    expect(fs.statSync(MAKEBETTERJPEGS_SCRIPT_ASSET.sourcePath).size).toBeGreaterThan(100);
    expect(fs.readFileSync(MAKEBETTERJPEGS_WASM_ASSET.sourcePath).subarray(0, 4)).toEqual(Buffer.from([0, 97, 115, 109]));
    const metadata = JSON.parse(fs.readFileSync('engine/pkg/build.json', 'utf8')) as Record<string, string>;
    expect(metadata.revision).toMatch(/^[0-9a-f]{40}$/);
    expect(metadata.wasmSha256).toMatch(/^[0-9a-f]{64}$/);
  });
});
