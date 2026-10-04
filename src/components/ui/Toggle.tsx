import type { ReactNode } from 'react';
import { track } from '../../api/track';

interface ToggleProps {
  label: ReactNode;
  /** Plain label used in the terminal narration. */
  name: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  swatch?: string;
}

export function Toggle({ label, name, checked, onChange, swatch }: ToggleProps) {
  return (
    <label className="flex min-h-9 cursor-pointer items-center justify-between gap-3 text-sm">
      <span className="flex items-center gap-2">
        {swatch && <span className="h-2.5 w-2.5 rounded-full" style={{ background: swatch }} aria-hidden="true" />}
        {label}
      </span>
      <span className="relative inline-flex">
        <input
          type="checkbox"
          role="switch"
          className="peer sr-only"
          checked={checked}
          onChange={(e) => {
            const v = e.currentTarget.checked;
            track.set(name, checked ? 'on' : 'off', v ? 'on' : 'off');
            onChange(v);
          }}
        />
        <span className="h-5 w-9 rounded-full border border-input bg-sunken transition-colors peer-checked:border-transparent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus" />
        <span className="absolute left-[3px] top-[3px] h-3.5 w-3.5 rounded-full bg-muted shadow-1 transition-[transform,background] peer-checked:translate-x-4 peer-checked:bg-on-accent" />
      </span>
    </label>
  );
}
