import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { GLOSSARY_BY_ID } from '../../content/glossary';
import { Popover } from './Popover';

/**
 * Inline glossary term: dotted underline, plain definition on hover, focus or
 * tap, with a link to the full glossary entry.
 */
export function Term({ id, children }: { id: string; children?: ReactNode }) {
  const g = GLOSSARY_BY_ID[id];
  if (!g) throw new Error(`Unknown glossary term "${id}"`);
  return (
    <Popover
      trigger={(p) => (
        <button
          type="button"
          {...p}
          className="cursor-help border-b border-dotted border-[color-mix(in_oklab,currentColor_55%,transparent)] p-0 text-left font-[inherit] text-[length:inherit] leading-[inherit] text-inherit decoration-transparent hover:border-accent hover:text-accent"
        >
          {children ?? g.term}
        </button>
      )}
    >
      <span className="block font-medium">{g.term}</span>
      <span className="mt-1 block text-muted">{g.plain}</span>
      <Link to={`/glossary#${g.id}`} className="mt-2 inline-block font-medium text-accent underline underline-offset-2">
        Glossary entry
      </Link>
    </Popover>
  );
}
