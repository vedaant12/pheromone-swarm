import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from './client';

export interface Query<T> {
  data: T | null;
  error: string | null;
  /** True until the request for the current key (and reload count) settles. */
  loading: boolean;
  reload: () => void;
}

interface Settled<T> {
  token: string;
  data: T | null;
  error: string | null;
}

/**
 * Minimal data hook: runs `fn` on mount and whenever `key` changes, keeps the
 * last good data while reloading, and surfaces errors as text. No cache: every
 * page shows what the backend says right now.
 */
export function useApi<T>(fn: () => Promise<T>, key: string): Query<T> {
  const [nonce, setNonce] = useState(0);
  const token = `${key}#${nonce}`;
  const [settled, setSettled] = useState<Settled<T>>({ token: '', data: null, error: null });
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });

  useEffect(() => {
    let alive = true;
    fnRef
      .current()
      .then((d) => {
        if (alive) setSettled({ token, data: d, error: null });
      })
      .catch((e: unknown) => {
        if (alive) setSettled((prev) => ({ token, data: prev.data, error: errorMessage(e) }));
      });
    return () => {
      alive = false;
    };
  }, [token]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data: settled.data, error: settled.token === token ? settled.error : null, loading: settled.token !== token, reload };
}
