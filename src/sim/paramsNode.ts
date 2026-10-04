/**
 * Node-only loader: reads `shared/sim_params.json` from disk and installs it.
 * Used by scripts and unit tests; the browser loads params from the API.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { installParams, type SimParamsFile } from './params';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PARAMS_PATH = join(REPO_ROOT, 'shared', 'sim_params.json');

export function paramsSha256(): string {
  return createHash('sha256').update(readFileSync(PARAMS_PATH)).digest('hex');
}

export function loadParamsFromDisk(): SimParamsFile {
  return installParams(JSON.parse(readFileSync(PARAMS_PATH, 'utf8')));
}
