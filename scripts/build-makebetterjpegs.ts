import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dependency = resolve(process.env.MAKEBETTERJPEGS_SOURCE || resolve(root, '../makebetterjpegs'));
const staged = resolve(root, '.cache/makebetterjpegs/source');
const target = resolve(root, '.cache/makebetterjpegs/target');
const output = resolve(root, 'engine/pkg');
const lock = readFileSync(resolve(dependency, 'Cargo.lock'), 'utf8');
const bindgenVersion = lock.match(/name = "wasm-bindgen"\nversion = "([^"]+)"/)?.[1];
if (!bindgenVersion) throw new Error('makebetterjpegs Cargo.lock has no wasm-bindgen version');
const bindgen = process.env.WASM_BINDGEN || resolve(
  dependency, `target/wasm-smoke/wasm-bindgen-cli-${bindgenVersion}/bin/wasm-bindgen`,
);
const localWasiSdk = resolve(dependency, 'target/toolchains/wasi-sdk');
// libheif and libde265 for the in-wasm HEIF decode, built by the dependency's
// `scripts/vcpkg-install.sh wasm32-wasip1`; its build.rs links them from here.
const wasmLibheif = '.vcpkg/installed-wasm';

// A fresh copy each time, so files the dependency deleted cannot linger as modules.
rmSync(staged, { recursive: true, force: true });
mkdirSync(resolve(staged, '.vcpkg'), { recursive: true });
mkdirSync(output, { recursive: true });
for (const name of ['Cargo.toml', 'Cargo.lock', 'README.md', 'build.rs', 'rust-toolchain.toml', 'plugins', 'src', 'third_party']) {
  cpSync(resolve(dependency, name), resolve(staged, name), { recursive: true });
}
symlinkSync(resolve(dependency, wasmLibheif), resolve(staged, wasmLibheif));
const library = readFileSync(resolve(staged, 'src/lib.rs'), 'utf8');
writeFileSync(resolve(staged, 'src/lib.rs'), `${library}\n#[cfg(target_arch = "wasm32")]\nmod pwa;\n`);
cpSync(resolve(root, 'engine/bindings.rs'), resolve(staged, 'src/pwa.rs'));
// Expose parsed metadata without upstream's synthesized compatibility defaults.
execFileSync('patch', ['--batch', '--forward', '-p1', '-i', resolve(root, 'engine/compatibility.patch')], {
  cwd: staged, stdio: 'inherit',
});

// Run from the staged copy so rustup selects the dependency's pinned toolchain.
execFileSync('cargo', [
  'build', '--manifest-path', resolve(staged, 'Cargo.toml'), '--locked', '--offline',
  '--lib', '--profile', 'wasm-release', '--target', 'wasm32-unknown-unknown',
  '--target-dir', target,
], {
  cwd: staged,
  stdio: 'inherit',
  env: {
    ...process.env,
    ULTRAHDR_SRC_DIR: resolve(staged, 'third_party/libultrahdr'),
    ULTRAHDR_JPEG_SRC_DIR: resolve(staged, 'third_party/libjpeg-turbo'),
    ...(process.env.WASI_SDK_PATH || !existsSync(localWasiSdk) ? {} : { WASI_SDK_PATH: localWasiSdk }),
  },
});
const builtWasm = resolve(target, 'wasm32-unknown-unknown/wasm-release/makebetterjpegs.wasm');
execFileSync(bindgen, [
  builtWasm, '--target', 'web', '--remove-name-section', '--out-dir', output,
], { stdio: 'inherit' });
const factoryOutput = resolve(root, '.cache/makebetterjpegs/factory');
execFileSync(bindgen, [
  builtWasm, '--target', 'no-modules', '--remove-name-section', '--out-dir', factoryOutput,
], { stdio: 'inherit' });
cpSync(resolve(factoryOutput, 'makebetterjpegs.js'), resolve(output, 'makebetterjpegs_factory.js'));
const wasm = readFileSync(resolve(output, 'makebetterjpegs_bg.wasm'));
const revision = execFileSync('git', ['-C', dependency, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
writeFileSync(resolve(output, 'build.json'), JSON.stringify({
  dependency: 'makebetterjpegs', revision,
  wasmSha256: createHash('sha256').update(wasm).digest('hex'),
}, null, 2) + '\n');
console.log(`Built makebetterjpegs ${revision}: ${wasm.length} WASM bytes`);
