import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../codec/lib.rs', import.meta.url));
const destination = fileURLToPath(new URL('../web/codec.wasm', import.meta.url));
await mkdir(dirname(destination), { recursive: true });
const result = spawnSync(process.env.WAVEDELTA_RUSTC || 'rustc', [
  '--edition=2021', '--crate-type=cdylib', '--target=wasm32-unknown-unknown',
  '-C', 'opt-level=3', '-C', 'panic=abort', '-C', 'strip=symbols',
  source, '-o', destination,
], { stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
const bytes = await readFile(destination);
console.log('Built web/codec.wasm (' + bytes.byteLength.toLocaleString('en-US') + ' bytes).');
