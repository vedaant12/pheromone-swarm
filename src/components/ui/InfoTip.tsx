import { Info } from 'lucide-react';
import { Popover } from './Popover';

/** A small "i" button that explains a control in plain words. Keyboard and touch accessible. */
export function InfoTip({ label, text }: { label: string; text: string }) {
  return (
    <Popover
      trigger={(p) => (
        <button
          type="button"
          {...p}
          aria-label={`About ${label}`}
          className="-m-1.5 inline-grid h-7 w-7 place-items-center rounded-full text-subtle hover:bg-tint hover:text-accent"
        >
          <Info size={14} strokeWidth={1.5} aria-hidden="true" />
        </button>
      )}
    >
      {text}
    </Popover>
  );
}
