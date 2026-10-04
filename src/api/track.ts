/**
 * Client narration pipeline (Appendix A's closed event schema).
 *
 * Clicks, settings and page opens are sent as they happen; other events
 * (gestures, errors) are batched for up to 500 ms or 20 events.
 * Batches go over the WebSocket when it is open, else `POST /api/events`;
 * `sendBeacon` on page hide. Runtime errors are captured and sent through the same pipe. Every
 * button press is narrated: controls with their own `track` call give a
 * specific line, the rest a generic CLICK with the control's name. Only the
 * whitelisted fields below ever leave the browser.
 */
import { SESSION_ID } from './session';
import { stream } from './stream';

type Scalar = string | number | boolean;

type ClientEvent =
  | { t: number; kind: 'nav'; page: string }
  | { t: number; kind: 'click'; page: string; control: string; context?: Record<string, Scalar> }
  | { t: number; kind: 'set'; page: string; control: string; from: Scalar; to: Scalar }
  | { t: number; kind: 'gesture'; page: string; gesture: string; summary: string }
  | { t: number; kind: 'error'; page: string; message: string; stack?: string };

const FLUSH_MS = 500;
const FLUSH_AT = 20;

let queue: ClientEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let currentPage = 'Overview';
let lastNavAt = -Infinity;

function now(): number {
  return Math.round(performance.timeOrigin + performance.now());
}

function flush(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!queue.length) return;
  const events = queue;
  queue = [];
  if (stream.isOpen()) {
    stream.send({ type: 'event', events });
    return;
  }
  void fetch('/api/events', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session_id: SESSION_ID, events }),
    keepalive: true,
  }).catch(() => {
    /* backend down: narration is best-effort; the stream indicator shows the outage */
  });
}

/**
 * Queue one event. `now` sends it immediately: explicit clicks, settings and
 * page opens are tracked at the start of their handler, so sending them at once
 * puts "CLICK Run" in the terminal before the "run started" the click causes.
 */
function push(e: ClientEvent, now = false): void {
  queue.push(e);
  if (now || queue.length >= FLUSH_AT) flush();
  else if (!timer) timer = setTimeout(flush, FLUSH_MS);
}

/**
 * The generic line queued by the document click listener for the click being
 * handled right now. A control's own `track` call during that same click
 * replaces it, so one press always gives exactly one terminal line.
 */
let generic: ClientEvent | null = null;

function claim(): void {
  if (!generic) return;
  const i = queue.indexOf(generic);
  if (i >= 0) queue.splice(i, 1);
  generic = null;
}

const CLICKABLE = 'button, a[href], summary, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"], [role="radio"]';

/** The control's visible or accessible name, without shortcut hints or icons. */
function controlName(el: Element): string {
  const label = el.getAttribute('aria-label') ?? el.getAttribute('title');
  if (label) return label.trim().slice(0, 80);
  const copy = el.cloneNode(true) as Element;
  for (const n of copy.querySelectorAll('kbd, svg, [aria-hidden="true"]')) n.remove();
  const text = (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
  return (text || el.tagName.toLowerCase()).slice(0, 80);
}

function onAnyClick(ev: MouseEvent): void {
  const target = ev.target instanceof Element ? ev.target : null;
  const el = target?.closest(CLICKABLE);
  if (!el || el.closest('[data-track="off"]')) return;
  if ((el instanceof HTMLButtonElement && el.disabled) || el.getAttribute('aria-disabled') === 'true') return;
  // In-app links are narrated as NAV when the page opens.
  if (el instanceof HTMLAnchorElement && el.origin === location.origin) return;
  const e: ClientEvent = { t: now(), kind: 'click', page: currentPage, control: controlName(el) };
  queue.push(e);
  generic = e;
  // React handlers for this click run synchronously after this capture listener;
  // if none claimed the line by the end of the event, send it.
  setTimeout(() => {
    if (generic === e) {
      generic = null;
      flush();
    }
  }, 0);
}

export const track = {
  page(): string {
    return currentPage;
  },
  nav(page: string): void {
    // React StrictMode (development) runs mount effects twice; one page open is one line.
    const at = performance.now();
    if (page === currentPage && at - lastNavAt < 1000) return;
    lastNavAt = at;
    currentPage = page;
    stream.setPage(page);
    push({ t: now(), kind: 'nav', page }, true);
  },
  click(control: string, context?: Record<string, Scalar>): void {
    claim();
    push(context ? { t: now(), kind: 'click', page: currentPage, control, context } : { t: now(), kind: 'click', page: currentPage, control }, true);
  },
  set(control: string, from: Scalar, to: Scalar): void {
    claim();
    if (from === to) return;
    push({ t: now(), kind: 'set', page: currentPage, control, from, to }, true);
  },
  gesture(gesture: string, summary: string): void {
    claim();
    push({ t: now(), kind: 'gesture', page: currentPage, gesture, summary });
  },
  error(message: string, stack?: string): void {
    const e: ClientEvent = stack
      ? { t: now(), kind: 'error', page: currentPage, message: message.slice(0, 500), stack: stack.slice(0, 4000) }
      : { t: now(), kind: 'error', page: currentPage, message: message.slice(0, 500) };
    push(e);
  },
  flush,
};

let installed = false;

/** Capture runtime errors and flush on page hide. Call once at startup. */
export function installTracking(): void {
  if (installed) return;
  installed = true;
  document.addEventListener('click', onAnyClick, true);
  window.addEventListener('error', (ev) => track.error(ev.message || 'Uncaught error', ev.error instanceof Error ? ev.error.stack : undefined));
  window.addEventListener('unhandledrejection', (ev) => {
    const r: unknown = ev.reason;
    track.error(r instanceof Error ? r.message : `Unhandled rejection: ${String(r)}`, r instanceof Error ? r.stack : undefined);
  });
  window.addEventListener('pagehide', () => {
    if (!queue.length) return;
    const body = new Blob([JSON.stringify({ session_id: SESSION_ID, events: queue })], { type: 'application/json' });
    queue = [];
    navigator.sendBeacon('/api/events', body);
  });
}
