import { useEffect, useState, type ReactNode } from 'react';
import { api, errorMessage } from '../../api/client';
import { installParams, paramsInstalled } from '../../sim/params';
import { ErrorState, Loading, Skeleton } from '../ui/States';

/**
 * Loads `GET /api/params` (validated with zod) and installs it into the
 * simulator before any page renders. If the backend is down, every page shows
 * that plainly with a retry, instead of running on stale or bundled data.
 */
export function DataGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(paramsInstalled());
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (ready) return;
    let alive = true;
    api
      .params()
      .then((p) => {
        if (!alive) return;
        installParams(p.params);
        setReady(true);
      })
      .catch((e: unknown) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [ready, attempt]);
  if (ready) return <>{children}</>;
  if (error) {
    return (
      <div className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6 lg:px-10">
        <ErrorState
          title="Could not load the simulation parameters"
          message={`${error} The page needs the backend because every number here comes from it.`}
          onRetry={() => {
            setError(null);
            setAttempt((a) => a + 1);
          }}
        />
      </div>
    );
  }
  return (
    <Loading label="Loading simulation parameters">
      <div className="mx-auto max-w-[1280px] space-y-4 px-4 pt-10 sm:px-6 lg:px-10">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-11 w-72" />
        <Skeleton className="h-5 w-[min(36rem,90%)]" />
        <Skeleton className="h-[420px] w-full" />
      </div>
    </Loading>
  );
}
