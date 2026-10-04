/**
 * Test harness: an isolated backend (port 8788, its own database and logs under
 * `.e2e/`) that tests can restart, plus readers for its terminal narration.
 *
 * The backend is spawned detached with stdout redirected to `.e2e/backend.log`,
 * so the narration a person would see in their terminal is what the tests read.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
const STATE = join(ROOT, '.e2e');
const API_PORT = 8788;
const WEB_PORT = 5175;
const API = `http://127.0.0.1:${API_PORT}`;
const LOG = join(STATE, 'backend.log');
const JSONL = join(STATE, 'logs', 'swarm.jsonl');
const PID = join(STATE, 'backend.pid');

/** Wipe state from a previous run. */
export function resetState(): void {
  rmSync(STATE, { recursive: true, force: true });
  mkdirSync(join(STATE, 'logs'), { recursive: true });
}

async function waitHealthy(timeoutMs = 30_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  let last = '';
  while (Date.now() < until) {
    try {
      const r = await fetch(`${API}/api/health`);
      if (r.ok) return;
      last = `HTTP ${r.status}`;
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
    await new Promise((res) => setTimeout(res, 200));
  }
  throw new Error(`backend did not become healthy on ${API} (${last}); see ${LOG}`);
}

export async function startBackend(): Promise<number> {
  mkdirSync(join(STATE, 'logs'), { recursive: true });
  const out = openSync(LOG, 'a');
  const child = spawn(join(ROOT, 'python', '.venv', 'bin', 'python'), ['-m', 'api'], {
    cwd: join(ROOT, 'python'),
    detached: true,
    stdio: ['ignore', out, out],
    env: {
      ...process.env,
      NO_COLOR: '1',
      FORCE_COLOR: '',
      SWARM_API_PORT: String(API_PORT),
      SWARM_DB_PATH: join(STATE, 'swarm.db'),
      SWARM_LOG_DIR: join(STATE, 'logs'),
      SWARM_CORS_ORIGINS: `http://localhost:${WEB_PORT},http://127.0.0.1:${WEB_PORT}`,
      SWARM_RATE_LIMIT: '100000',
      SWARM_SWEEP_WORKERS: '2',
    },
  });
  child.unref();
  if (!child.pid) throw new Error('could not spawn the backend');
  writeFileSync(PID, String(child.pid));
  await waitHealthy();
  return child.pid;
}

export async function stopBackend(): Promise<void> {
  if (!existsSync(PID)) return;
  const pid = Number(readFileSync(PID, 'utf8'));
  rmSync(PID, { force: true });
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    return; // already gone
  }
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await new Promise((res) => setTimeout(res, 100));
  }
  process.kill(pid, 'SIGKILL');
}

export async function restartBackend(): Promise<void> {
  await stopBackend();
  await startBackend();
}

// ------------------------------------------------------------------ narration

/** Terminal lines exactly as printed (NO_COLOR), with the timestamp column removed. */
export function terminalLines(): string[] {
  if (!existsSync(LOG)) return [];
  return readFileSync(LOG, 'utf8')
    .split('\n')
    .filter((l) => /^\d\d:\d\d:\d\d {2}/.test(l))
    .map((l) => l.slice(10));
}

export interface LogRecord {
  ts: string;
  cat: string;
  msg: string;
  session_id: string | null;
  ctx: Record<string, unknown>;
}

export function records(sessionId?: string): LogRecord[] {
  if (!existsSync(JSONL)) return [];
  const out: LogRecord[] = [];
  for (const line of readFileSync(JSONL, 'utf8').split('\n')) {
    if (!line) continue;
    const r = JSON.parse(line) as LogRecord;
    if (!sessionId || r.session_id === sessionId) out.push(r);
  }
  return out;
}

/** Interaction lines (CLICK / SET / GESTURE) for one browser session. */
export function interactions(sessionId: string): LogRecord[] {
  return records(sessionId).filter((r) => r.cat === 'CLICK' || r.cat === 'SET' || r.cat === 'GESTURE');
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(API + path, init);
  if (!r.ok) throw new Error(`${init?.method ?? 'GET'} ${path} -> ${r.status}: ${await r.text()}`);
  return (await r.json()) as T;
}
