import { lazy, Suspense } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router';
import { AppShell } from './components/layout/AppShell';
import { DataGate } from './components/layout/DataGate';
import { Skeleton } from './components/ui/States';
import { ToastProvider } from './components/ui/Toast';

const Overview = lazy(() => import('./pages/Overview'));
const Simulator = lazy(() => import('./pages/Simulator'));
const Experiments = lazy(() => import('./pages/Experiments'));
const Replay = lazy(() => import('./pages/Replay'));
const Robots = lazy(() => import('./pages/Robots'));
const Method = lazy(() => import('./pages/Method'));

function PageSkeleton() {
  return (
    <div role="status" aria-label="Loading page" className="mx-auto max-w-[1280px] space-y-4 px-4 pt-10 sm:px-6 lg:px-10">
      <Skeleton className="h-9 w-56" />
      <Skeleton className="h-5 w-[min(36rem,90%)]" />
      <Skeleton className="h-[380px] w-full" />
    </div>
  );
}

function NotFound() {
  return (
    <div className="mx-auto max-w-[1280px] px-4 py-20 sm:px-6 lg:px-10">
      <span className="micro block text-accent">Error 404</span>
      <h1 className="mt-2.5 text-h1 font-semibold">No page here</h1>
      <p className="mt-3 text-[17px] text-muted">
        Try the{' '}
        <Link to="/" className="font-medium text-accent underline underline-offset-2">
          Overview
        </Link>{' '}
        or the{' '}
        <Link to="/simulator" className="font-medium text-accent underline underline-offset-2">
          Simulator
        </Link>
        .
      </p>
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AppShell>
          <DataGate>
            <Suspense fallback={<PageSkeleton />}>
              <Routes>
                <Route path="/" element={<Overview />} />
                <Route path="/simulator" element={<Simulator />} />
                <Route path="/experiments" element={<Experiments />} />
                <Route path="/replay" element={<Replay />} />
                <Route path="/robots" element={<Robots />} />
                <Route path="/method" element={<Method />} />
                {/* Removed pages: old links land on the Overview instead of a 404. */}
                <Route path="/glossary" element={<Navigate to="/" replace />} />
                <Route path="/design" element={<Navigate to="/" replace />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </DataGate>
        </AppShell>
      </ToastProvider>
    </BrowserRouter>
  );
}
