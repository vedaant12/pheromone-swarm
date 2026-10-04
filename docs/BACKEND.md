# Backend

## Entrypoint

**[`python/api/__main__.py`](../python/api/__main__.py)**, run as `python -m api` from
the `python/` folder (`npm run dev:api` does exactly that). It sets up the
narration logger and starts uvicorn in factory mode on `api.main:create_app`,
listening on `SWARM_API_HOST:SWARM_API_PORT` (default `127.0.0.1:8787`).

`create_app` in [`python/api/main.py`](../python/api/main.py) boots in this
order and refuses to start if any step fails, saying why in the terminal:

1. Validate `shared/sim_params.json` against the Pydantic schema (`python/sim/schema.py`).
2. Open `data/swarm.db` in WAL mode and apply pending migrations.
3. Mark runs and sweeps left open by a previous process as `interrupted`.
4. Load `data/robots.json` and seed robots and derived presets (idempotent).
5. Start the sweep manager's process pool and the WebSocket hub.

```text
00:19:30  DATA    loaded sim_params.json | schema=2 | sha256=29411e82fe60
00:19:30  DB      database ready at data/swarm.db | schema_version=1 | mode=WAL
00:19:30  DATA    robot catalogue: 17 platforms | gaps=17
00:19:30  DB      seeded 17 robots and 20 presets | ms=2.2
00:19:30  BOOT    backend ready on http://127.0.0.1:8787 | version=1.0.0
```

## Module layout

| Module | Responsibility |
|---|---|
| `__main__.py` | Process entrypoint (`python -m api`) |
| `main.py` | `create_app`: boot sequence, middleware, CORS, routers, shutdown |
| `config.py` | `Settings` from `SWARM_*` environment variables, with defaults |
| `state.py` | `AppState`: the process-wide services routes depend on |
| `narrate.py` | Plain-English terminal lines (categories, colours) and `logs/swarm.jsonl` |
| `middleware.py` | Request ids, body-size limit (413), `POST` rate limit (429), one `API` line per request |
| `errors.py` | One error envelope for every failure: `{"error": {"code", "message", "details"}}` |
| `models.py` | Every request, response and WebSocket message as Pydantic models (the OpenAPI source) |
| `db.py` | SQLite connection handling (WAL, one writer lock) and the migration runner |
| `migrations/NNNN_name.sql` | Schema changes, applied in order and checksummed |
| `catalogue.py` | Robot catalogue loading, derived comms presets, database seeding, the params store |
| `bandwidth.py` | The bandwidth model (mirrored in `src/sim/bandwidth.ts`, checked by `test_bandwidth.py`) |
| `runs.py` | Interactive runs: register, ingest telemetry batches, keyframes, events, state changes |
| `sweeps.py`, `sweep_worker.py` | Sweep queue on a process pool; one headless run per job |
| `hub.py` | WebSocket fan-out, thread-safe so sweep threads can publish progress |
| `client_events.py` | Validates browser events against the closed schema (Appendix A) and narrates them |
| `routes/` | `core` (health, params, robots, presets, bandwidth), `runs`, `sweeps`, `events`, `stream` (WebSocket) |

The simulator itself is in `python/sim/`, a line-for-line port of `src/sim/`
that the parity tests keep bit-exact.

## Add an endpoint

1. Define request and response models in `models.py` (`extra="forbid"` on
   anything a client sends, so unknown fields are rejected).
2. Add the handler to the router in `routes/` that fits, or create a new
   router and include it in `main.py`. Give the handler a one-line docstring:
   it becomes the description in OpenAPI and in the README's endpoint table.
   Declare `response_model` and the error responses (`responses=ERRORS`).
3. Raise `ApiError(status, code, message, details)` for expected failures, so
   the client gets the standard envelope and the terminal a `WARN` line.
4. Narrate anything a person would want to see in the terminal with
   `narrate(category, "a plain sentence", **context)`.
5. Run `npm run types:gen`. It regenerates `shared/openapi.json`, the
   TypeScript types in `src/api/schema.gen.ts` and the endpoint table in
   `README.md`. Add a zod validator in `src/api/validators.ts` that
   `satisfies z.ZodType<...>` the generated type, and a method in `src/api/client.ts`.
6. Add a test in `python/tests/test_api.py` (status codes, envelope, database effect).

## Add a migration

1. Create `python/api/migrations/NNNN_short_name.sql` with the next number,
   for example `0002_run_tags.sql`. Plain SQL; statements separated by `;`.
2. Restart the backend. The migration runs in its own transaction and is
   recorded in `schema_migrations` with a checksum; the terminal says so.
3. Never edit a migration that has been applied anywhere: the checksum check
   will refuse to start. Write a new migration instead.
4. Update the Pydantic models and `runs.py`/`sweeps.py` queries, then run
   `npm run types:gen` if the API shape changed.

## Persistence and restarts

- Runs stream telemetry over the WebSocket in batches and are written as they
  arrive. A run whose browser disappears is closed on the next start as
  `interrupted`, keeping every tick that arrived.
- Each finished sweep run is written immediately, so a restart loses at most
  the runs in flight. The sweep is marked `interrupted`; its finished runs stay.
- Replay re-simulates a run from its seed, settings and arena events, and checks
  the state digest at every 500-tick keyframe against the recording.

## Security basics

- Every input is validated by Pydantic; unknown fields are rejected.
- Request bodies above `SWARM_MAX_BODY_BYTES` get 413; `POST` requests above
  `SWARM_RATE_LIMIT` per minute per client get 429.
- CORS and WebSocket origins are limited to `SWARM_CORS_ORIGINS`.
- Browser events are a closed schema. Anything else is rejected with a `WARN`
  line naming the field, and is never printed. No secrets are logged; the
  backend holds none.
