/** One id per browser tab, used to correlate terminal lines and runs. */
const KEY = 'pheromone-swarm.session';

function make(): string {
  const rand = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `s-${rand}`;
}

export const SESSION_ID: string = (() => {
  try {
    const saved = sessionStorage.getItem(KEY);
    if (saved) return saved;
    const id = make();
    sessionStorage.setItem(KEY, id);
    return id;
  } catch {
    return make();
  }
})();
