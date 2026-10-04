/** App-wide commands (palette and shortcuts dispatch them; pages listen). */
export type Command =
  | { kind: 'run-toggle' }
  | { kind: 'step' }
  | { kind: 'restart' }
  | { kind: 'platform'; robotId: string | null }
  | { kind: 'tour' };

const EVENT = 'swarm:command';

export function dispatchCommand(c: Command): void {
  window.dispatchEvent(new CustomEvent<Command>(EVENT, { detail: c }));
}

export function onCommand(fn: (c: Command) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<Command>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

/** True when keyboard shortcuts must not fire (user is typing). */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}
