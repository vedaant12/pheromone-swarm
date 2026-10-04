# Pheromone Swarm

**Digital pheromone field compression for bandwidth-constrained swarm coordination.**

**Live site: https://pheromone-swarm.vercel.app** (also at https://pheromone-swarm.onrender.com)
(free hosting: the backend sleeps after 15 idle minutes, so the first visit can take up to a
minute before it shows Live)

Robots here find food the way ants do, with scent trails. The trails live on a
shared digital map, and every robot keeps telling its neighbours by radio what
it smells. This project asks one question: if each number in those messages is
squeezed to 8 bits, does that chatter fit inside a real robot's radio, and what
does the squeezing cost?

![The Simulator page, dark theme](docs/screenshots/simulator.dark.png)

- **Overview**: the question and the short answer, with numbers computed live.
- **Simulator**: the swarm running in your browser. Pick a real robot platform
  and see how much of its radio the messages use.
- **Experiments**: sweeps of many runs on the server (swarm size × seed × bit depth).
- **Replay**: any recorded run, re-simulated and checked tick for tick.
- **Robots**: the catalogue of real robots and radios, with a source for every number.
- **Method**, **Glossary**, **Design system**: how it works, in plain words.

Everything you see is real: there is no mock data. Runs and sweeps are stored in
SQLite and survive restarts. Every click is narrated in plain English in the
terminal that runs the backend.

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Node.js | 20.19 or newer (tested on 26.7) | for the app, Vite and the test tools |
| Python | 3.11 or newer (tested on 3.12.10) | for the backend, sweeps and the paper |
| A Chromium for tests | installed by Playwright | only for `npm run test:e2e`, `perf`, `shots` |

macOS and Linux are tested. On Windows, use WSL.

## Setup

```bash
npm install
```

```bash
python3 -m venv python/.venv
```

```bash
python/.venv/bin/pip install -e "./python[api,data,paper,dev]"
```

```bash
npx playwright install chromium
```

## Run it

```bash
npm run dev
```

This starts both halves in one terminal:

- **web** at http://localhost:5174 (Vite; `/api` is proxied to the backend)
- **api** at http://127.0.0.1:8787 (FastAPI, started by `python -m api`; the entrypoint
  file is [`python/api/__main__.py`](python/api/__main__.py), see [docs/BACKEND.md](docs/BACKEND.md))

The database is created at `data/swarm.db` on first start. Then the terminal
narrates what happens. These lines are from a real session (`docs/evidence/phase-3/terminal-session.txt`):

```text
00:49:11  NAV     Opened page "Simulator"
00:49:12  SET     Robot platform: Ideal channel -> Crazyflie 2.1  (comms radius 60 cells, budget 2000 kbit/s nominal) | page=Simulator
00:49:12  CLICK   Simulator -> "Run"  (20 robots, seed 7, 8-bit, 16x ticks, via button)
00:49:12  SIM     run_8b581a started | arena=Two food patches | robots=20 | seed=7 | bits=8-bit | platform=Crazyflie 2.1
00:49:13  STATS   run_8b581a at tick 500: 4 of 396 food delivered, 35% of the arena explored, 15.0 neighbours on average, radio delivering 1,508 kbit/s across the swarm
00:46:34  SWEEP   sweep_79ea15f5 queued: 24 runs (4 sizes x 3 seeds x 2 bit depths) | arena=Crowded arena | platform=Crazyflie 2.1 | bits=8-bit, float32 | ticks=2000
```

Set `NO_COLOR=1` for plain output. Every line is also written as JSON to
`logs/swarm.jsonl` with correlation ids (session, run, sweep, request).

## Deployment

The live site at https://pheromone-swarm.onrender.com runs on [Render](https://render.com)
from [`render.yaml`](render.yaml). In production there is one process: the backend
serves the built UI from `dist/` and the API on the same port.

- **Build:** [`render-build.sh`](render-build.sh) runs `npm ci`, `npm run build`, then
  installs the backend into `python/.venv`.
- **Start:** [`render-start.sh`](render-start.sh) runs `python -m api` on Render's `$PORT`.
- **Updates:** every push to `main` redeploys automatically (about 5 minutes).
- **Narration:** the lines shown above appear in the service's **Logs** tab on Render.
- **Storage:** the free plan has no persistent disk, so saved runs and sweeps are
  wiped when the service sleeps or redeploys. Attach a Render disk and point
  `SWARM_DB_PATH` at it to keep them.

The same UI is also hosted on [Vercel](https://vercel.com) from [`vercel.json`](vercel.json)
at https://pheromone-swarm.vercel.app. Vercel only serves the pages: it forwards `/api`
requests to the Render backend, and the WebSocket connects to Render directly
(`VITE_STREAM_URL`), so both links share one backend and one database.

To try the one-process setup locally (stop `npm run dev` first, it uses port 8787):

```bash
npm run build && npm run dev:api
```

Then open http://127.0.0.1:8787.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Backend and frontend together, narrated in one terminal |
| `npm run dev:api` / `dev:web` | Only the backend (8787) / only Vite (5174) |
| `npm run build` | Type-check and build the production bundle into `dist/` |
| `npm run preview` | Serve `dist/` on 4173 (needs the backend running) |
| `npm run check` | Every static gate: ESLint, tsc, Vitest, build, knip, the design gate (no raw colours, no default Tailwind colours, three fonts only), contrast (224 pairs), mock scan, data and type checks, parity traces, ruff, mypy, pytest |
| `npm run test:e2e` | Playwright: every page in both themes, every button narrated, persistence across a backend restart, axe, readability. Uses its own backend (8788) and Vite (5175) |
| `npm run verify` | `check` then `test:e2e` |
| `npm run paper` | Regenerate the paper's sweep numbers and figures from pinned seeds into `docs/paper/` |
| `npm run perf` | Frame rate, simulation throughput, JS size and time to first data into `docs/evidence/phase-6/` (run against `npm run preview`) |
| `npm run shots` | Screenshot every page in both themes into `docs/screenshots/` |
| `npm run types:gen` | Regenerate `shared/openapi.json`, the TS API types and the endpoint table below |
| `npm run traces` | Export TypeScript traces for the parity tests |
| `npm run robots:fetch` / `robots:check` | Rebuild the robot catalogue from its sources / verify it |
| `npm run mock-scan` | The final mock sweep on its own |

## Environment variables

All optional. Defaults are what `npm run dev` uses.

| Variable | Default | Used by | Meaning |
|---|---|---|---|
| `SWARM_API_HOST` | `127.0.0.1` | backend | Interface to listen on |
| `SWARM_API_PORT` | `8787` | backend, Vite proxy | Backend port |
| `SWARM_WEB_PORT` | `5174` | Vite | Dev server port |
| `SWARM_PREVIEW_PORT` | `4173` | Vite preview | Preview server port |
| `SWARM_DB_PATH` | `data/swarm.db` | backend | SQLite database file |
| `SWARM_LOG_DIR` | `logs/` | backend | Where `swarm.jsonl` is written |
| `SWARM_ROBOTS_PATH` | `data/robots.json` | backend | Robot catalogue |
| `SWARM_CORS_ORIGINS` | `http://localhost:5174`, `http://127.0.0.1:5174`, and the same on 4173 | backend | Origins allowed for CORS and the WebSocket |
| `SWARM_MAX_BODY_BYTES` | `2000000` | backend | Request body limit (413 above it) |
| `SWARM_RATE_LIMIT` | `600` | backend | `POST` requests per minute per client (429 above it) |
| `SWARM_SWEEP_WORKERS` | CPU cores − 1, at most 6 | backend | Processes that run sweeps |
| `NO_COLOR` / `FORCE_COLOR` | unset / `1` in `dev:api` | backend | Terminal colours off / on |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React pages] --> SIM[TS SwarmEngine<br/>src/sim]
    SIM --> CANVAS[Canvas renderer]
    UI --> TRACK[track: click, set,<br/>gesture, nav, error]
  end
  subgraph Backend[FastAPI on 8787: python -m api]
    REST[REST /api/*]
    WS[WebSocket /api/stream]
    NARR[Terminal narration<br/>+ logs/swarm.jsonl]
    SWEEP[Sweep manager<br/>process pool]
    PYSIM[Python SwarmEngine<br/>python/sim]
  end
  DB[(SQLite, WAL<br/>data/swarm.db)]
  PARAMS[shared/sim_params.json]
  ROBOTS[data/robots.json<br/>from data/robots.sources.json]

  UI -- fetch /api --> REST
  SIM -- run telemetry, keyframes, events --> WS
  TRACK -- event batches --> WS
  WS -- sweep progress, run state --> UI
  REST --> DB
  WS --> DB
  SWEEP --> PYSIM
  SWEEP --> DB
  REST --> NARR
  WS --> NARR
  PARAMS --> SIM
  PARAMS --> PYSIM
  PARAMS --> REST
  ROBOTS --> REST
```

The same simulation exists twice, in TypeScript (browser) and Python (sweeps,
paper), and the two are bit-exact: `python/tests/test_parity.py` replays
TypeScript traces in Python tick by tick. Details are in
[docs/SIMULATION.md](docs/SIMULATION.md).

## API endpoints

Generated from the OpenAPI document by `npm run types:gen`; `npm run check`
fails if this table is out of date. The interactive docs are at
http://127.0.0.1:8787/docs while the backend runs.

<!-- endpoints:start (generated by scripts/gen_openapi.py; do not edit) -->

| Method | Path | What it does | Success |
|---|---|---|---|
| `GET` | `/api/bandwidth` | Evaluate the bandwidth model: message size, demand, available capacity and radio use. | 200 |
| `POST` | `/api/events` | Accept a batch of browser events (Appendix A schema) and narrate them in the terminal. | 200 |
| `GET` | `/api/health` | Liveness, versions, database status and the loaded parameter hash. | 200 |
| `GET` | `/api/params` | The validated simulation parameters (`shared/sim_params.json`) and their sha256. | 200 |
| `GET` | `/api/presets` | Arena presets and the comms presets derived from each robot's primary radio. | 200 |
| `GET` | `/api/robots` | The robot catalogue, with per-field provenance and the fields marked unavailable. | 200 |
| `GET` | `/api/robots/{robot_id}` | One robot from the catalogue, with sources and quotes for every spec. | 200 |
| `GET` | `/api/runs` | List recorded runs, newest first by default, with paging and sorting. | 200 |
| `POST` | `/api/runs` | Register a new interactive run before its telemetry streams in. | 201 |
| `GET` | `/api/runs/{run_id}` | One run with its telemetry series, arena events and replay keyframes. | 200 |
| `PATCH` | `/api/runs/{run_id}` | Rename a run or mark it saved. | 200 |
| `DELETE` | `/api/runs/{run_id}` | Delete a run and all its telemetry. | 204 |
| `GET` | `/api/stream/protocol` | The WebSocket message schema for `/api/stream`, as JSON Schema. | 200 |
| `GET` | `/api/sweeps` | List sweeps with their status and progress. | 200 |
| `POST` | `/api/sweeps` | Queue a sweep (sizes × seeds × bit depths) to run on the server's worker processes. | 202 |
| `GET` | `/api/sweeps/{sweep_id}` | One sweep with every run's metrics. | 200 |
| `POST` | `/api/sweeps/{sweep_id}/cancel` | Cancel a queued or running sweep; finished runs are kept. | 200 |
| `WS` | `/api/stream` | Live run telemetry, sweep progress and browser events; the message schema is served by `GET /api/stream/protocol` | 101 |

<!-- endpoints:end -->

## Data

- `shared/sim_params.json`: every physical constant, preset and UI range, with
  an `assumptions` block marking each modelling choice `assumption`, `derived`
  or `measured`. Validated on load by both engines.
- `data/robots.json`: 17 real robots, built by `npm run robots:fetch` from
  `data/robots.sources.json`. Every spec carries its source URL, the quoted text
  it came from, and a status: `published` (quoted from a source), `derived`
  (computed from quoted values, with the formula) or `unavailable` (no source
  found, shown as such in the app, never guessed).
- `data/swarm.db`: runs, telemetry, keyframes, arena events and sweeps.
  Migrations in `python/api/migrations/` are applied and checksummed at start-up.

## Testing

```bash
npm run verify
```

`verify` takes about four minutes on an M4 laptop (`check` under a minute, `test:e2e` about three and a half). The e2e suite
starts its own backend on 8788 with a fresh database under `.e2e/`, so it never
touches your data or a running `npm run dev`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Port 5174 is already in use` | Another Vite is running. Stop it, or set `SWARM_WEB_PORT`. |
| `address already in use` on 8787 | A backend is already running (`lsof -iTCP:8787 -sTCP:LISTEN`). Stop it, or set `SWARM_API_PORT` for both halves. |
| The header shows **Offline** | The backend is not running or not reachable. Start `npm run dev:api`; the indicator reconnects on its own. |
| WebSocket closes with 403 | The page's origin is not in `SWARM_CORS_ORIGINS`. Add it. |
| `ModuleNotFoundError: No module named 'api'` | The editable install is missing. Rerun the `pip install -e` step above. On macOS, if it persists, the `.pth` file may have the hidden flag: `chflags nohidden python/.venv/lib/python3.*/site-packages/*.pth`. |
| `fetch_robots.py` fails with a certificate error | Install the `data` extra (it brings `certifi`). |
| `npm run check` says generated files are stale | Run `npm run types:gen` and commit the result. |
| Start again from an empty database | Stop the backend, delete `data/swarm.db*` and `logs/`, start again. |
| Files like `swarm 2.db` or `.last-run 2.json` appear | The project sits in a folder synced by iCloud Drive (Desktop and Documents often are), which keeps conflict copies. A live SQLite database should not be synced: set `SWARM_DB_PATH` (and `SWARM_LOG_DIR`) to a folder outside it, for example `~/Library/Application Support/pheromone-swarm/`. |

## Further reading

- [docs/BACKEND.md](docs/BACKEND.md): the backend's entrypoint, module layout,
  and how to add an endpoint or a migration
- [docs/SIMULATION.md](docs/SIMULATION.md): wire format, parity, modelling choices
- [REPORT.md](REPORT.md): what changed, with evidence, and what is still unverified
- [AUDIT.md](AUDIT.md), [STATUS.md](STATUS.md), [CHANGELOG.md](CHANGELOG.md)
- [design-system/pheromone-swarm/MASTER.md](design-system/pheromone-swarm/MASTER.md): tokens, type, motion
- [docs/ui-audit.md](docs/ui-audit.md) and [docs/ui-after-report.md](docs/ui-after-report.md): the UI upgrade, before and after, with measurements
- [docs/paper/summary.md](docs/paper/summary.md): the reproducible results
