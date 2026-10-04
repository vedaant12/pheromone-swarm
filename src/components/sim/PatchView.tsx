interface PatchViewProps {
  patch: Float64Array | null;
  patchSize: number;
  max: number;
  caption: string;
}

/** A patch as two small heat grids (food, home) with exact values on hover. */
export function PatchView({ patch, patchSize, max, caption }: PatchViewProps) {
  const n = patchSize * patchSize;
  const cell = patchSize > 7 ? 12 : 16;
  const grid = (offset: number, color: string, name: string) => (
    <div>
      <div className="micro mb-1.5 text-subtle">{name}</div>
      <div
        className="grid gap-px overflow-hidden rounded-[var(--radius-sm)] bg-line ring-1 ring-line"
        style={{ gridTemplateColumns: `repeat(${patchSize}, ${cell}px)` }}
        role="img"
        aria-label={`${caption}: ${name.toLowerCase()} values, ${patchSize} by ${patchSize}`}
      >
        {Array.from({ length: n }, (_, i) => {
          const v = patch ? (patch[offset + i] ?? 0) : 0;
          const a = Math.min(1, Math.sqrt(v / max));
          return (
            <span
              key={i}
              title={v.toFixed(4)}
              style={{ height: cell, background: `color-mix(in oklab, ${color} ${Math.round(a * 100)}%, var(--surface))` }}
              className={i === Math.floor(n / 2) ? 'outline outline-1 -outline-offset-1 outline-fg' : ''}
            />
          );
        })}
      </div>
    </div>
  );
  return (
    <figure className="m-0">
      <figcaption className="mb-1.5 text-sm font-medium">{caption}</figcaption>
      <div className="flex gap-3">
        {grid(0, 'var(--trail-food)', 'Food')}
        {grid(n, 'var(--trail-home)', 'Home')}
      </div>
    </figure>
  );
}
