/**
 * WebSocket client for `/api/stream` (protocol v1, see python/api/routes/stream.py).
 *
 * - Sends `hello` on every (re)connect, `ping` every heartbeat.
 * - Reconnects with exponential backoff (0.5 s doubling to 15 s, with jitter).
 * - Queues outgoing messages while disconnected (bounded) and flushes on reconnect,
 *   so telemetry survives a backend restart.
 * - Exposes its status to React through `useStreamStatus()`.
 */
import { useSyncExternalStore } from 'react';
import { SESSION_ID } from './session';
import { wsServerSchema, type WsServerMessage } from './validators';

export type StreamStatus = 'connecting' | 'open' | 'reconnecting' | 'offline';

const PROTOCOL_VERSION = 1;
const HEARTBEAT_MS = 15_000;
const MAX_QUEUE = 2_000;

type Handler = (msg: WsServerMessage) => void;

/**
 * Where the stream lives. Same host as the page by default; a static host that cannot
 * proxy WebSockets (Vercel) sets `VITE_STREAM_URL` at build time to reach the backend directly.
 */
function streamUrl(): string {
  const configured: unknown = import.meta.env.VITE_STREAM_URL;
  if (typeof configured === 'string' && configured) return configured;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/api/stream`;
}

class StreamClient {
  private ws: WebSocket | null = null;
  private status: StreamStatus = 'connecting';
  private listeners = new Set<() => void>();
  private handlers = new Set<Handler>();
  private queue: string[] = [];
  private attempt = 0;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private page = 'Overview';
  private started = false;
  /** Number of times the connection has been re-established (for the indicator). */
  reconnects = 0;

  start(): void {
    if (this.started) return;
    this.started = true;
    this.open();
  }

  setPage(page: string): void {
    this.page = page;
  }

  private setStatus(s: StreamStatus): void {
    if (s === this.status) return;
    this.status = s;
    for (const l of this.listeners) l();
  }

  private open(): void {
    let ws: WebSocket;
    try {
      ws = new WebSocket(streamUrl());
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      if (this.attempt > 0) this.reconnects++;
      this.attempt = 0;
      this.setStatus('open');
      ws.send(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION, session_id: SESSION_ID, page: this.page }));
      const pending = this.queue;
      this.queue = [];
      for (const m of pending) ws.send(m);
      this.heartbeat = setInterval(() => this.sendNow({ type: 'ping', t: performance.now() }), HEARTBEAT_MS);
    };
    ws.onmessage = (ev) => {
      let raw: unknown;
      try {
        raw = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      const parsed = wsServerSchema.safeParse(raw);
      if (!parsed.success) {
        console.warn('Ignoring a stream message that does not match protocol v1', raw);
        return;
      }
      for (const h of this.handlers) h(parsed.data);
    };
    ws.onclose = () => {
      if (this.heartbeat) clearInterval(this.heartbeat);
      this.heartbeat = null;
      this.ws = null;
      this.scheduleRetry();
    };
    ws.onerror = () => ws.close();
  }

  private scheduleRetry(): void {
    this.setStatus(this.attempt >= 6 ? 'offline' : 'reconnecting');
    const base = Math.min(15_000, 500 * 2 ** this.attempt);
    const delay = base * (0.75 + Math.random() * 0.5);
    this.attempt++;
    if (this.retry) clearTimeout(this.retry);
    this.retry = setTimeout(() => this.open(), delay);
  }

  /** Reconnect immediately (used by the indicator's retry button). */
  retryNow(): void {
    this.attempt = 0;
    if (this.retry) clearTimeout(this.retry);
    if (!this.ws) this.open();
  }

  isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  private sendNow(msg: unknown): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  /** Send now, or queue until the connection is back. Returns false if dropped. */
  send(msg: unknown): boolean {
    if (this.sendNow(msg)) return true;
    if (this.queue.length >= MAX_QUEUE) return false;
    this.queue.push(JSON.stringify(msg));
    return true;
  }

  on(handler: Handler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getStatus = (): StreamStatus => this.status;
}

export const stream = new StreamClient();

export function useStreamStatus(): StreamStatus {
  return useSyncExternalStore(stream.subscribe, stream.getStatus, () => 'connecting');
}
