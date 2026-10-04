# Audit: state of the repo before the production upgrade

> **Update after Phase 7 (2026-10-04).** The findings below describe the repo
> *before* the upgrade and are kept as written.
>
> - **Backend entrypoint:** [`python/api/__main__.py`](python/api/__main__.py),
>   run as `python -m api` from `python/` (or by `npm run dev`), serving
>   `127.0.0.1:8787`. See `docs/BACKEND.md`.
> - **Frontend port:** 5174 (`vite.config.ts`, `SWARM_WEB_PORT`).
> - **Final mock sweep:** the grep in section 3 now runs as `npm run mock-scan`
>   (`scripts/mock-scan.mjs`) inside `npm run check`, over `src`, `python/sim`,
>   `python/api`, `scripts` and `e2e`. Result: no mock or placeholder data. Five
>   hits remain, each allowed with a reason: three input `placeholder` hint
>   attributes or styles, and two lines in the e2e test that asserts no mock text
>   is shown. Tests and labelled fixtures are excluded, as in Phase 0.

Date: 2026-10-03. Scope: everything under `/Users/vedaantuttarkar/Documents/EDI`
as left by "Step 1" of the earlier 10-step plan. Read-only except this file,
`docs/evidence/phase-0/`, and the screenshot tooling noted in section 7.

Two premises in the upgrade brief do not match the repo, and the audit records
them rather than assuming them:

- **There is no backend and no Python sweep yet.** The Python package
  (`python/sim/`) is a simulator port used only by tests; there is no sweep
  module, no HTTP server, no database.
- **The frontend runs on port 5173, not 5174** (Vite default; `.claude/launch.json:7-8`).

## 1. Map

### Frontend routes (`src/App.tsx:30-35`)

| Path | Page | File |
|---|---|---|
| `/` | Overview | `src/pages/Home.tsx` |
| `/simulator` | Simulator | `src/pages/Simulator.tsx` |
| `/dashboard` | Experiments | `src/pages/Dashboard.tsx` |
| `/replay` | Replay | `src/pages/Replay.tsx` |
| `/docs` | Method | `src/pages/Docs.tsx` |
| `*` | Not found | `src/App.tsx:14-21` |

There is no Robots page, no glossary, no `/design` route.

### Backend routes

None. No server code exists anywhere in the repo.

### Network calls made by the frontend

None. `grep -rn "fetch(\|new WebSocket\|XMLHttpRequest\|sendBeacon\|EventSource" src scripts`
returns nothing. All data is produced in the browser:

- the live sim runs in `src/hooks/useSimulation.ts` (RAF loop at line 142-158);
- sweeps run in a Web Worker started at `src/pages/Dashboard.tsx:41`;
- saved runs live in `localStorage` (`src/sim/store.ts:30` key, read at `:34`, written at `:45`);
- the theme choice lives in `localStorage` (`src/components/AppShell.tsx:17,30`).

### Dev-server ports

Vite 5173 (`.claude/launch.json:7-8`, Vite default). No backend port.

## 2. Backend reality

There is no backend. `python/` contains `sim/` (a NumPy port of the TS engine)
and `tests/`. Nothing starts a server; nothing persists data. The brief's
"backend entrypoint" will be created in Phase 1 (`python/api/main.py`, port 8787).

## 3. Mock inventory

Search command (kept for the final check, also in `scripts/mock-scan.sh` from Phase 7):

```bash
grep -rnEi "mock|fake|dummy|placeholder|lorem|hardcod|sample data|TODO|FIXME" src python/sim python/api scripts \
  --include='*.ts' --include='*.tsx' --include='*.py' | grep -vE "\.test\.|/tests?/"
```

Result today: **no mock data and no faked responses.** The only `setTimeout`
calls are a toast timer (`src/pages/Simulator.tsx:122`) and a yield between
replay slices (`src/sim/store.ts:143`). Neither fakes data.

Hardcoded values that are not results but will need to come from the API or
parameters:

| Where | What | Problem |
|---|---|---|
| `src/pages/Dashboard.tsx:9` | `SIZES = [5, 10, 20, 50]` | sweep grid hardcoded in the UI |
| `src/pages/Home.tsx:47,49` | hero sim uses 24 robots, seed 21 | demo settings in code |
| `src/pages/Home.tsx:12-43` | `STAGES` with Built/Next/Planned status | status claims typed by hand |
| `src/pages/Home.tsx:15,112` | "2 channels, 5 by 5 cells", "Six stages" | numbers written into prose |
| `src/pages/Simulator.tsx:36,68,261,288-289,297,312,392-394` | speeds, default seed 7, slider ranges, bit depths, patch sizes, physics slider ranges | UI ranges in code, not in params |
| `src/pages/Docs.tsx:27` | `WIRE` table | documentation of the wire format, duplicated from `src/sim/messages.ts` comments |

## 4. `sim_params.json`: where it is read or duplicated

Read in exactly two places, once per language:

- TS: `src/sim/params.ts:6` (static JSON import; typed, **not schema-validated**)
- Python: `python/sim/params.py:17` (`PARAMS_PATH`, read at `load_params`; **not schema-validated**)

Also referenced (hash only) by `scripts/export-trace.ts:35` and `python/tests/test_parity.py:33`.

Physics constants duplicated as literals in both simulators instead of living in the file:

| Constant | TS | Python |
|---|---|---|
| spawn radius = 0.5 × nest radius | `src/sim/robots.ts:40` | `python/sim/robots.py:53` |
| wall bounce turn = π × (0.5 + u) | `src/sim/robots.ts:143` | `python/sim/robots.py:147` |
| detour turn jitter ± 0.25 rad | `src/sim/robots.ts:140` | `python/sim/robots.py:144` |

(`0.25` in the diffusion stencil and `0.5` in round-half-up are definitions, not tunable parameters.)

There is no notion of real-world units (metres, seconds, radio bitrate) anywhere.

## 5. Root cause of "Waiting for data" and "No runs yet"

Neither is a failing call; there are no calls. Both are empty states for data
that only exists in memory after a user action:

- **Simulator "Waiting for data"** is printed by `src/components/LineChart.tsx:168`
  when every series is empty. The series come from `useSimulation`'s history
  (`src/hooks/useSimulation.ts`), which only fills while the RAF loop runs
  (`:142-158`), i.e. after **Run** is pressed. On page load the history is empty,
  so all three charts say "Waiting for data", and the empty axes print
  meaningless ticks (`nice(0)` returns 1, `LineChart.tsx:49,88`, so labels read
  "1 B, 1 B, 0 B"). Additionally, when the tab is hidden the browser throttles
  `requestAnimationFrame` to ~2 Hz (measured in Step 1), so the charts fill very slowly.
- **Experiments "No runs yet"** is `src/pages/Dashboard.tsx:160`. Results live in
  React state (`:31`) filled by the worker; they are cleared on every new sweep
  (`:43`) and **lost on refresh**. Nothing is saved, so every visit starts empty.
- Replay's "No saved runs" (`src/pages/Replay.tsx:189`) is the same story with
  `localStorage`: per-browser, invisible to any backend, lost on storage clear.

## 6. Sim vs sweep divergence

There is no Python sweep yet, so the comparison is TS sim vs Python sim:

- **Physics: no divergence.** `python/tests/test_parity.py` replays four TS traces
  (8,500 ticks, up to 50 robots) and the robot state matches bit for bit
  (max error 0), message bytes match (per-tick CRC digest), field sums match to rtol 1e-5
  (NumPy pairwise summation).
- **The in-browser sweep (`src/workers/sweep.worker.ts`) is the only sweep.**
  Its results are TS numbers, not Python numbers, and are never persisted.
- **Communication does not affect behaviour.** Robots steer from the
  ground-truth field (`src/sim/robots.ts:88-95`); received patches are counted
  but never used. So bit depth cannot change task performance, and the brief's
  claim ("8-bit ... at almost no cost to performance") is currently vacuous:
  performance is identical for every bit depth by construction. This must be
  fixed before any performance comparison means anything (Phase 2).
- **No float32 mode.** `quantBits` is limited to 1-16 (`src/sim/messages.ts`
  flags nibble); the "float32" line on the Simulator chart is computed as
  `4 bytes × values` (`src/sim/baseline.ts`, `fp32RxBytes`), not by sending float32 frames.
- **No radio model.** Every message is delivered; there is no capacity limit.

## 7. Lint / type / build baseline

Full output: `docs/evidence/phase-0/baseline.txt`.

| Check | Errors |
|---|---|
| ESLint | 0 |
| `tsc -b` (current config) | 0 |
| `tsc` app with `noUncheckedIndexedAccess` + `exactOptionalPropertyTypes` | **94** |
| `tsc` node scripts with the same flags | **49** |
| `vite build` | passes |
| Vitest | 12 / 12 pass |
| ruff, mypy --strict (sim), pytest | clean, 48 / 48 pass |

No `no-explicit-any` rule, no unused-code check, no raw-hex gate.

Tooling added for this audit (only): `@playwright/test` + Chromium to take
screenshots (`scripts/shoot.ts`). `.npmrc` sets `legacy-peer-deps=true` because
`openapi-typescript@7` declares a TS 5 peer while the repo uses TS 6.

## 8. Light-mode defects

Screenshots: `docs/evidence/phase-0/screenshots/*.light.png`.

**Overview** (`overview.light.png`)
- Food sources render as flat brown blobs; on a light ground they read as dirt, not food.
- Home scent glow is a heavy blue disc that hides the nest outline.
- Numbers are typed into prose ("2 channels, 5 by 5 cells", "Six stages").
- Stage status chips ("Built / Next / Planned") are hand-written and already stale.

**Simulator** (`simulator.light.png`)
- Empty charts show "Waiting for data" with nonsense axis labels (1 B, 1 B, 0 B; 1, 1, 0; 1 %, 1 %, 0 %) and "–" legend values.
- Physics slider end labels ("0.950", "0.00") hang outside the panel padding on the left.
- Disabled "Save run" is 50 % opacity text on a near-white button: below 3:1.
- Seed input is not aligned with the Robots slider row.
- Pale canvas ground and pale panels have almost no separation; the canvas is a large empty pale area before Run.
- Robots stacked in the nest at tick 0 overlap into an unreadable knot.

**Experiments** (`dashboard.light.png`)
- Empty state has no primary call to action inside it; the only button is in the side panel.
- The large dashed empty region is mostly blank space.

**Replay** (`replay.light.png`)
- Empty state is fine; the list is per-browser only (see section 5).

**Method** (`docs.light.png`)
- The wire-format "Type" column wraps ("u16 / LE") at desktop width.
- The parameters table stretches the key and value columns far apart.
- "On this page" links are low-contrast grey.
- No units on any parameter; no mention of real-world scale.

## 9. Risks and order of attack

Risks:
1. **The headline claim needs a mechanism.** Without a radio capacity model and
   without received data influencing behaviour, "no cost to performance" cannot
   be measured. Adding both changes the physics in two languages; the existing
   bit-exact parity test is the safety net.
2. **Robot specs must be real.** 17 platforms, many with sparse or JS-rendered
   spec pages. Risk of gaps; the schema must allow `unavailable`.
3. **Stricter TS flags** add ~140 type errors to fix.
4. **Persisting high-rate telemetry** (up to ~4k ticks/s at 64×) needs batching.
5. **Scope.** Eight phases; motion and gesture work (Phase 6) must not break parity or determinism (canvas edits must be replayable).

Order: Phase 1 backend + persistence and schema validation; Phase 2 robot data,
bandwidth model, float32 frames, radio capacity and use of received data (with
parity kept bit-exact); Phase 3 narration; Phase 4 design system; Phase 5 copy;
Phase 6 motion and gestures; Phase 7 hardening.
