# Changelog

This project is not under version control (the owner's choice: changes are made
in place, all phases in one pass). Where the brief asks for commits and
`phase-N-complete` tags, this file records each phase instead.

## Frontend UI/UX upgrade, 2026-10-04

Design only: no change to the backend, API, database, simulation or data flow.
The terminal narration and every e2e check of it are unchanged and passing.

- **Audit first:** `docs/ui-audit.md`, with 64 "before" screenshots
  (`docs/screenshots/before/`, 8 pages × 2 themes × 1920/1440/1280/768).
- **Tokens:** `src/styles/tokens.css` is the brief's token file (blue-black
  instrument panel with cyan and violet in dark; cream, peach, rose and teal with a
  burnt-orange accent in light), plus a marked extension section (chart series,
  arena extras, primary button, header bar). Every Tailwind colour name maps to it;
  Tailwind's default palette is switched off.
- **Fonts:** Inter, Space Grotesk and JetBrains Mono as variable fonts from
  `@fontsource-variable/*`, latin files preloaded, metric-matched fallback faces
  generated from Capsize metrics. The old static files in `public/fonts/` are gone.
- **Gates:** `scripts/check-colors.mjs` (replaces `check-hex.mjs`) fails on raw
  colours, default Tailwind colours or stray font families; `check-contrast.ts`
  now composites translucent tokens and checks 224 pairs, writing
  `docs/evidence/contrast.md`.
- **Components:** new `Page`, `PageHeader`, `Panel`, `Badge`, `StatStrip`; rebuilt
  Button (gradient primary with glow, 32/40/48 px, explained disabled states),
  Stat (colour bar and tint), Segmented, Toggle, Slider, Gauge, Toast, Drawer,
  BottomSheet, palette, tour, empty and error states; `.data-table` and `.field`
  styles. Lucide icons (1.5 px) replace Phosphor.
- **Navigation:** sticky translucent bar, gradient logo tile and two-line wordmark,
  tinted active pill, live-status pill, menu below 1024 px.
- **Pages:** every page uses the shared header; Overview has a display headline
  and a live-arena instrument panel with real stats; Simulator, Experiments,
  Replay and Robots have stat strips, panels, data tables and badges.
- **Canvas:** reads the new arena tokens at draw time and on theme change, blends
  the field glow with `--field-blend-mode`, draws a hairline grid, keeps broadcast
  rings faint, and restarts trails after jumps (no more long streaks).
- **Charts:** a validated four-colour series palette per theme (the brief's light
  teal was nudged for chroma); raised tooltips with elevation.
- **Fixed on the way:** a `dl` holding a `p` (axe), muted text on tints (axe),
  the Robots page wider than a phone, hidden tooltips affecting layout, and an e2e
  test that assumed the arena was above the fold.

## Production upgrade, 2026-10-03 to 2026-10-04

### Phase 0: audit

- `AUDIT.md`: every mock and hard-coded value with file and line, where
  parameters were read and duplicated, why pages said "Waiting for data" and
  "No runs yet", baseline error counts, and light-mode defects.
- Evidence: `docs/evidence/phase-0/` (baseline output, light-mode screenshots).

### Phase 1: real backend

- FastAPI backend in `python/api/`, started by `python -m api`
  (entrypoint `python/api/__main__.py`) on port 8787, and by `npm run dev`
  together with Vite.
- SQLite in WAL mode with versioned, checksummed migrations (`migrations/0001_init.sql`):
  robots, presets, runs, run telemetry, keyframes, arena events, sweeps, sweep runs.
- Endpoints for health, parameters, robots, presets, the bandwidth model, runs,
  sweeps and browser events; a WebSocket (`/api/stream`) for run telemetry,
  sweep progress and events, with a published message schema.
- Sweeps run on a process pool with the Python simulator, are cancellable, and
  survive restarts (finished runs kept, the sweep marked interrupted).
- `shared/sim_params.json` v2 with a validated schema (Pydantic, mirrored by zod),
  an `assumptions` block, and the UI ranges the pages use. The frontend reads it
  from `/api/params`; nothing is duplicated in code.
- Typed client: OpenAPI to `src/api/schema.gen.ts`, zod validators checked against it.
- Simulator: a radio channel model (capacity per neighbourhood, deterministic
  drops), float32 frames, recruitment by message, replayable arena events,
  state digests and keyframes. TypeScript and Python stay bit-exact (parity tests).

### Phase 2: real robots and the bandwidth model

- `data/robots.json`: 17 real robots built by `scripts/fetch_robots.py` from
  `data/robots.sources.json`, with a source URL, quote and status
  (`published`, `derived`, `unavailable`) for every spec; `--check` verifies it.
- The bandwidth model in Python and TypeScript, checked against each other.
- Simulator platform selector: a robot sets comms radius, speed and radio
  budget; headline "X% of a real Crazyflie 2.1 radio" with a float32 comparison.
- Robots page: table, filters, sort, provenance marks, a drawer with quotes and
  sources, side-by-side compare.

### Phase 3: terminal narration

- Every line is a plain sentence with a category (BOOT, NAV, CLICK, SET,
  GESTURE, SIM, STATS, SWEEP, DB, WS, API, DATA, WARN, ERROR), colour on a TTY,
  JSON in `logs/swarm.jsonl` with correlation ids.
- The browser sends a closed set of events (Appendix A); anything else is
  rejected with a `WARN` naming the field and is never printed.
- Every button is narrated: controls with their own tracking give a specific
  line, the rest a generic one with the control's name. Clicks are sent at
  once, so "CLICK Run" prints before the "run started" it causes.

### Phase 4: design system

- Tokens in `src/styles/tokens.css` (the only place colours are written), dark
  and light themes, self-hosted fonts (Space Grotesk, Inter, JetBrains Mono).
- A `/design` page; gates for raw hex values and WCAG contrast (94 pairs).
- Command palette, shortcuts sheet, toasts, drawers, bottom sheet, tour.

### Phase 5: plain language

- Overview and Method rewritten plain-first, with technical detail in
  expandable boxes; a glossary with inline terms; a guided tour.
- Readability measured by the e2e suite: Flesch-Kincaid grade 2.7 (Overview)
  and 5.3 (Method) against a target of 9 or below.

### Phase 6: motion and gestures

- Canvas: field glow, message pulses sized by bits, delivery bursts, trails,
  a precision wipe, quality tiers that degrade under load.
- Gestures: pan with inertia, wheel and pinch zoom, double-tap reset, long-press
  and right-click arena menu, brush, swipe on the replay timeline.
- `npm run perf`: 60 fps at 20, 50 and 100 robots on the production build.

### Phase 7: hardening and release

- Playwright e2e suite (42 tests) with its own backend and database: every page in both
  themes, every button narrated, slider drags give one line, persistence across a
  backend restart with verified replay, platform selector, figures checked
  against the API, axe in both themes, readability.
- Security basics: validation everywhere, body limit, `POST` rate limit,
  locked-down CORS and WebSocket origins; `npm audit` and `pip-audit` clean.
- Performance: Overview's start-up work moved off the first render (warm-up in
  slices, neighbour measurement in idle time), canvas space reserved, robots.txt.
  Lighthouse (mobile): performance 88 / 87, accessibility, best practices and SEO 100.
- `npm run paper`: pinned-seed results and figures with a manifest; reruns are byte-identical.
- Docs: README (generated endpoint table, Mermaid architecture), `docs/BACKEND.md`,
  `docs/SIMULATION.md`, `REPORT.md`.
- Final mock sweep (`npm run mock-scan`, part of `npm run check`): no mock data.

### Fixed during the final run-through

- Runs started at a non-default swarm size were not recorded (the swarm size was
  sent inside `overrides`). Found by the e2e suite.
- A run was labelled "ideal channel" when the platform was chosen before the
  first tick; the run now reads its settings when it registers.
- A run whose browser tab was closed stayed "running" until the next restart;
  it now finishes when the tab goes away (WebSocket close code 1001).
- The terminal named the wrong page on WebSocket disconnects.
- Raw platform ids ("crazyflie-2-1") showed in Overview, Experiments and Replay.
- Charts: delivery capped at 100%, plain decimals instead of scientific
  notation, a third chart colour that passes colour-vision checks.
- Gesture lines repeated the page name ("Simulator -> Simulator canvas -> ...")
  and printed zooms that changed nothing.
- The Robots page was 924 px wide on a 375 px phone (hidden table labels escaped
  the scroll box). Keyboard hints showed on phones. The phone nav now keeps the
  current page in view and fades only the edges that hide more links.
- Editing any Markdown file reloaded the open app: Vite now ignores files the
  browser never loads, and Tailwind scans only `src/`.
- Two Vite servers sharing one dependency cache served each other stale modules;
  the e2e suite now has its own cache (`SWARM_VITE_CACHE`).
- e2e additions: keyboard shortcuts and canvas gestures; no page wider than a phone.

## Step 1, earlier

The original build (TypeScript simulator, Python port, parity tests, first UI).
See `docs/SIMULATION.md`.
