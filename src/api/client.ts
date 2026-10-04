/**
 * Typed API client. Every call goes to a relative `/api/...` URL (Vite proxies
 * it to the backend on :8787), validates the response with zod, and turns
 * both HTTP errors and malformed payloads into an `ApiError` the UI can show.
 */
import type { z } from 'zod';
import {
  errorEnvelopeSchema,
  eventsAckSchema,
  healthSchema,
  paramsResponseSchema,
  presetsSchema,
  robotListSchema,
  robotSchema,
  runCreatedSchema,
  runDetailSchema,
  runListSchema,
  runSchema,
  sweepCreatedSchema,
  sweepDetailSchema,
  sweepListSchema,
  sweepSchema,
  type RunCreate,
  type SweepCreate,
} from './validators';

class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details: unknown = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

async function request<T>(method: Method, path: string, schema: z.ZodType<T> | null, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? { accept: 'application/json' } : { 'content-type': 'application/json', accept: 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (err) {
    throw new ApiError(0, 'network', 'The backend is not reachable. Start everything with `npm run dev`.', String(err));
  }
  if (res.status === 204) return undefined as T;
  let json: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      throw new ApiError(res.status, 'bad_payload', `${method} /api${path} returned something that is not JSON (HTTP ${res.status}).`);
    }
  }
  if (!res.ok) {
    const env = errorEnvelopeSchema.safeParse(json);
    if (env.success) throw new ApiError(res.status, env.data.error.code, env.data.error.message, env.data.error.details);
    throw new ApiError(res.status, 'http_error', `${method} /api${path} failed with HTTP ${res.status}.`);
  }
  if (!schema) return json as T;
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue ? `${issue.path.join('.') || '(root)'}: ${issue.message}` : 'unknown';
    throw new ApiError(res.status, 'bad_payload', `The response from ${method} /api${path} did not match the expected schema (${where}).`, parsed.error.issues);
  }
  return parsed.data;
}

function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const api = {
  health: () => request('GET', '/health', healthSchema),
  params: () => request('GET', '/params', paramsResponseSchema),
  robots: () => request('GET', '/robots', robotListSchema),
  robot: (id: string) => request('GET', `/robots/${encodeURIComponent(id)}`, robotSchema),
  presets: () => request('GET', '/presets', presetsSchema),
  createRun: (body: RunCreate) => request('POST', '/runs', runCreatedSchema, body),
  listRuns: (o: { limit?: number; offset?: number; sort?: string; saved?: boolean } = {}) =>
    request('GET', `/runs${qs(o)}`, runListSchema),
  getRun: (id: string, maxPoints = 800) => request('GET', `/runs/${encodeURIComponent(id)}${qs({ max_points: maxPoints })}`, runDetailSchema),
  patchRun: (id: string, body: { name?: string; saved?: boolean }) => request('PATCH', `/runs/${encodeURIComponent(id)}`, runSchema, body),
  deleteRun: (id: string) => request<void>('DELETE', `/runs/${encodeURIComponent(id)}`, null),
  createSweep: (body: SweepCreate) => request('POST', '/sweeps', sweepCreatedSchema, body),
  listSweeps: (o: { limit?: number; offset?: number } = {}) => request('GET', `/sweeps${qs(o)}`, sweepListSchema),
  getSweep: (id: string) => request('GET', `/sweeps/${encodeURIComponent(id)}`, sweepDetailSchema),
  cancelSweep: (id: string) => request('POST', `/sweeps/${encodeURIComponent(id)}/cancel`, sweepSchema),
  postEvents: (body: { session_id: string; events: unknown[] }) => request('POST', '/events', eventsAckSchema, body),
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return String(err);
}
