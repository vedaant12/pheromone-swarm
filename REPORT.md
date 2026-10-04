# Report: production upgrade

Pheromone Swarm, digital pheromone field compression for bandwidth-constrained
swarm coordination. This report covers the production upgrade brief
(Phases 0 to 7 and the final run-through), carried out on 2026-10-03 and
2026-10-04 on macOS (Apple M4), Node 26.7, Python 3.12.10, Chromium from Playwright 1.63.

Everything marked as passing below was run for this report; the commands are given
so each can be repeated. What is not verified is listed in its own section.

## How the stack starts

```bash
npm run dev
```

- **Backend entrypoint: [`python/api/__main__.py`](python/api/__main__.py)**, run as
  `python -m api` from `python/` (the `dev:api` script). It starts uvicorn on
  `api.main:create_app` at `127.0.0.1:8787`. On start it validates
  `shared/sim_params.json`, opens `data/swarm.db` (WAL) and applies migrations,
  closes runs and sweeps left open by a previous process, and seeds the robot
  catalogue. Details: [docs/BACKEND.md](docs/BACKEND.md).
- **Frontend:** Vite on `http://localhost:5174`, proxying `/api` (including the
  `/api/stream` WebSocket) to the backend.
- Both write plain-English narration to the same terminal; the backend also writes
  `logs/swarm.jsonl`.

## Definition of done

| Item | State | Evidence |
|---|---|---|
| `npm run dev` starts backend and frontend | done | `docs/evidence/phase-3/terminal-session.txt` (clean start: migration applied, catalogue seeded, both servers up) |
| No mock data anywhere | done | `npm run mock-scan` (part of `npm run check`): no mock data; 5 allowed hits, each explained |
| `npm run check` passes | done | ESLint, tsc, Vitest (15), build, knip, hex gate, mock scan, contrast (94/94), robot data check, generated-types check, parity traces, ruff, ruff format, mypy (strict), pytest (77) |
| `npm run test:e2e` passes | done | 42 Playwright tests in `e2e/`, all passing in the final `npm run verify` |
| Plain-English terminal narration | done | every button narrated (e2e), clicks print before the events they cause (e2e), one line per slider drag (e2e), STATS milestones as sentences (e2e) |
| Contrast and axe in both themes | done | `docs/evidence/phase-4/contrast.txt`, `docs/evidence/phase-4/axe-dark.json`, `axe-light.json`: no serious or critical issues on any page |
| Readability targets | done | Overview grade 2.7, Method 5.3 (target ≤ 9); 8.6 and 11.1 words per sentence (target < 18): `docs/evidence/phase-5/` |
| `REPORT.md` with evidence | this file | |
| `STATUS.md` kept as a ledger | done | [STATUS.md](STATUS.md) |
| `AUDIT.md` and README name the backend entrypoint | done | top of [AUDIT.md](AUDIT.md), [README.md](README.md) "Run it" |

## What changed, per phase

There are no commit hashes: by the owner's instruction this folder is not under
version control and every change was made in place. [CHANGELOG.md](CHANGELOG.md)
records each phase instead; this is the summary.

| Phase | What changed | Evidence |
|---|---|---|
| 0 Audit | Audit of mocks, hard-coded values, duplicated parameters, data flow, baseline errors and light-mode defects | `AUDIT.md`, `docs/evidence/phase-0/` |
| 1 Backend | FastAPI + SQLite (WAL, checksummed migrations), runs and sweeps that persist and survive restarts, WebSocket stream, typed client from OpenAPI, params schema v2 | `docs/evidence/phase-1/api-tests.txt` (21 API tests), `docs/evidence/phase-1/parity.txt` (7 parity tests), `docs/BACKEND.md` |
| 2 Robots + bandwidth | 17-robot catalogue with per-spec provenance, bandwidth model in both languages, platform selector and headline, Robots page | `docs/evidence/phase-2/data-quality.md`, `docs/evidence/phase-2/bandwidth-tests.txt` |
| 3 Narration | Categorised plain-English lines, JSONL log, closed client-event schema, every button narrated | `docs/evidence/phase-3/terminal-session.txt`, `e2e/narration.spec.ts` |
| 4 Design system | Tokens, light and dark themes, self-hosted fonts, `/design` page, contrast and hex gates, palette, shortcuts | `docs/evidence/phase-4/`, `design-system/pheromone-swarm/MASTER.md`, `docs/screenshots/` |
| 5 Plain language | Overview and Method plain-first, glossary, inline terms, tour, readability gate | `docs/evidence/phase-5/` (scores, cold-read checklist) |
| 6 Motion + gestures | Canvas effects, quality tiers, gestures, view transitions, performance report | `docs/evidence/phase-6/perf.md`, `docs/evidence/phase-6/bundle.txt` |
| 7 Hardening | e2e suite, security basics, audits, Lighthouse, `npm run paper`, docs, mock sweep | `docs/evidence/phase-7/`, `docs/paper/` |

## Evidence

### Tests

| Suite | Count | Command | Result |
|---|---:|---|---|
| Python (API, parity, bandwidth, comms, primitives) | 77 | `cd python && .venv/bin/pytest` | all pass |
| TypeScript unit (simulator, replay, frames) | 15 | `npm test` | all pass |
| Playwright e2e | 42 | `npm run test:e2e` | all pass |

The e2e suite runs its own backend (port 8788, fresh database under `.e2e/`) and
its own Vite (5175). It covers: every page in both themes with no console errors;
every button on every page producing a terminal line; Run/Pause/Step/Restart
narrated in order, with the click before the run it starts; a 3-second slider
drag producing exactly one SET line; rejected out-of-schema events; a recorded
run surviving a backend restart and replaying with every checkpoint verified; the
platform selector setting radius and budget from the catalogue, with the run
labelled by platform; Overview, Robots and Experiments figures matching the API;
axe in both themes; theme toggle persistence; skip link and shortcuts sheet;
the Space, S and R shortcuts, wheel zoom, drag-to-pan and the replay K and L keys
narrated in order; no page wider than a 375 px phone screen; readability.

### Determinism and parity

- TypeScript and Python simulators are bit-exact on six recorded cases plus the
  headline sweep: positions, headings, deliveries, byte counts and a CRC over every
  message byte match tick for tick (`docs/evidence/phase-1/parity.txt`).
- Replay re-simulates a run from its seed, settings and arena events and checks a
  state digest at every 500-tick keyframe. Verified in the e2e suite after a
  backend restart, and by hand in the final run-through ("Verified: the replay
  matches the recording at all 3 checkpoints").
- `npm run paper` reruns are byte-identical (`runs.csv` and figures compared with `cmp`).

### Performance

Production build (`npm run build`, `vite preview`), headless Chromium, M4.

| Robots | Mean fps | p95 frame | Headless sim |
|---:|---:|---:|---:|
| 20 | 60.1 | 16.8 ms | 8,215 ticks/s |
| 50 | 60.2 | 16.8 ms | 5,171 ticks/s |
| 100 | 60.2 | 16.7 ms | 2,732 ticks/s |

60 fps is the headless ceiling. There is no "before" column: the old renderer was
replaced, not kept, so no like-for-like comparison exists.

| Route | JS on first visit (gzip) | Time to first real data |
|---|---:|---:|
| `/` | 190.5 kB | 889 ms |
| `/simulator` | 210.2 kB | 911 ms |

Lighthouse 12, mobile emulation (slow 4G, 4× CPU slowdown), against `vite preview`:

| Page | Performance | Accessibility | Best practices | SEO | FCP | LCP | TBT | CLS |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Overview | 88 | 100 | 100 | 100 | 2.1 s | 3.7 s | 0 ms | 0 |
| Simulator | 87 | 100 | 100 | 100 | 2.1 s | 3.8 s | 0 ms | 0 |

The first Lighthouse run scored 58 and 66: the Overview ran 1,500 simulation
ticks synchronously before first paint (TBT 1,050 ms) and canvases had no
reserved height (CLS 0.16). Both were fixed: warm-up now runs in slices across
frames, the neighbour measurement runs in idle time, and canvases reserve their
aspect ratio. Reports: `docs/evidence/phase-7/lighthouse-*.report.html`.

### Security

- Pydantic validation on every input, unknown fields rejected; one error envelope.
- Body limit 2 MB (413) and `POST` rate limit 600 per minute per client (429), both tested.
- CORS and WebSocket origins limited to the configured localhost origins; a WebSocket
  from another origin is refused (tested).
- Browser events are a closed schema; anything else is rejected with a `WARN` line
  and never printed (tested). The backend holds no secrets and logs none.
- `npm audit`: 0 vulnerabilities. `pip-audit`: no known vulnerabilities
  (`docs/evidence/phase-7/audit.txt`).

### Screenshots

`docs/screenshots/`: all eight pages in dark and light, taken from the final
run-through instance with real data (a sweep, saved runs). The e2e suite also
saves viewport screenshots of every page in both themes to
`docs/evidence/phase-7/screenshots/`.

## Results

`npm run paper` (`docs/paper/summary.md`, `docs/paper/manifest.json`): the crowded
arena, 2,000 ticks, 5 seeds, three platforms, three swarm sizes, 4-bit, 8-bit and
float32, 135 runs. Each platform supplies its radio only; robot speed is held at
the default so the radio is the only difference.

- **Crazyflie 2.1** (2 Mbit/s nominal), 50 robots: radio use 24% at 8-bit and 79%
  at float32. Every message arrives either way.
- **Thymio II** (250 kbit/s), 50 robots: radio use 192% at 8-bit and 638% at
  float32. 52% of 8-bit messages arrive against 16% of float32 ones.
- **e-puck v1.3** (115.2 kbit/s), 50 robots: radio use 139% at 8-bit and 447% at
  float32. 63% of 8-bit messages arrive against 21% of float32 ones.
- Food delivered does not differ beyond seed-to-seed noise between bit depths on
  any platform (for example Thymio II: 200 ± 37 at 8-bit, 222 ± 20 at float32).

So: squeezing to 8 bits cuts airtime by about 70% and, on slow shared radios,
gets three to four times more messages through. In this model the swarm's task
performance barely depends on the radio, because robots also smell the trail
directly and messages only add recruitment. That is a limit of the model, stated
on the Method page, not evidence that compression is free on real robots.

## Data quality

The catalogue (`data/robots.json`) holds 161 specs for 17 robots and their
radios: **82 published** (quoted from a source; quote and URL kept), **28
derived** (computed from published values; the formula is in the note) and
**51 unavailable** (no reachable source states the value). Unavailable values
are shown as gaps in the app and are never filled with guesses. In the
simulator, a robot without a published speed uses the default speed and one
without a published bitrate has no radio budget; the platform notes say so.

Main reasons for gaps: makers that do not publish a top speed (Crazyflie;
AlphaBot2, which gives only motor RPM; Duckiebot), makers that say "Wi-Fi" without
naming the standard, so no bitrate can be derived (Jackal, Duckiebot, Khepera IV),
and K-Team's own site failing certificate checks, so Khepera IV specs come from
other sources where any exist. Every derived and unavailable spec, with
its reason, is listed in the appendix (also in `docs/evidence/phase-2/data-quality.md`).

## Assumptions

From [STATUS.md](STATUS.md), and the parameters flagged `assumption` in the
`assumptions` block of `shared/sim_params.json`:

| Parameter | Value | Status | Meaning |
|---|---|---|---|
| `tickSeconds` | 0.05 s | assumption | one tick is 50 ms; 20 ticks per second |
| `cellSizeM` | 0.05 m | assumption | one cell is 5 cm; the arena is 6 m × 4 m |
| `channelEfficiency` | 0.5 | assumption | share of nominal bitrate left for payload after overhead, acknowledgements, retries and idle gaps |
| `headerBits` | 120 | derived | 13-byte header + 2-byte CRC on every frame |
| `senderBearingKnown` | 1 | assumption | a receiver can tell which direction a message came from (used by recruitment) |

Other assumptions: radio ranges above 60 cells (3 m) are clamped to 60 cells;
infrared links are modelled as the same shared channel as radios; robots without
a published speed use the default speed; for the paper, speed is held at the
default for every platform.

## Still broken, or not verified

Stated plainly. None of these is hidden in the app.

1. **No version control.** No commits, no `phase-N-complete` tags, no commit hashes in
   this report or the paper manifest (it records "not a git repository"). This was
   the owner's instruction.
2. **The final run-through was not done exactly as written.** The owner's own Vite was
   serving 5174 from a VS Code terminal, so `npm run dev` ran with the web half on
   5176 and `node_modules/.vite` was not deleted. The backend side was clean (fresh
   database and logs). The e2e suite repeats a fully clean start on every run.
3. **The manual pass was partial.** It ran in the in-app browser with the pane hidden,
   which pauses animation, so long runs were recorded headlessly. Navigation, platform
   choice, settings, dialogs, shortcuts, the theme toggle, a sweep, the robot drawer,
   saving and replay were checked by hand against the terminal.
4. **Some gestures are only narrated in code.** Wheel zoom, drag-to-pan and the
   keyboard shortcuts Space, S, R, `?`, K and L are covered by e2e tests. Pinch,
   long-press, swipe, the shift-drag brush and the precision-divider drag call the
   tracker in code but no automated test performs them (pinch and swipe need a
   touch device). `⌘K` was checked by hand.
5. **"Every control" means every button, tab and disclosure.** The e2e test clicks
   each one on every page. Sliders and selects are narrated as SET lines and two
   are tested (Robots slider, platform select); not every slider and select is
   tested individually.
6. **Lighthouse performance is 87–88, not 90+,** under mobile emulation. LCP (3.7–3.8 s)
   is bound by downloading about 200 kB of JavaScript over emulated slow 4G before
   the first heading renders. Code-splitting React, the router and motion further
   would be the next step.
7. **No outside reader was tested.** The cold-read checklist is a self-check against
   the page text.
8. **Phone width is checked for layout, not usability.** An e2e test confirms no page
   is wider than a 375 px screen (it caught the Robots page at 924 px, now fixed), and
   the Simulator and nav were looked at by eye. Touch gestures on a real phone were
   not tried.
9. **Browsers:** Chromium only. Firefox and Safari were not tested.
10. **The model is simple.** No signal strength, walls do not block radio, no
    retransmissions, and recruitment is the only way messages change behaviour, so
    task performance depends little on the radio (Method → Limits and assumptions).
11. **Steps 2 to 10 of the original build plan** (learned compression, event-triggered
    deltas, gossip, the ONNX dashboard) were not built. Only quantisation (1–16 bits
    and float32) is implemented and evaluated. The README no longer lists them as planned.
12. **Rate limiting is per process and in memory;** it resets when the backend restarts.
    It is a basic guard for a local tool, not a public-service control.
13. **The project folder is synced by iCloud Drive.** During this work the sync client
    left conflict copies such as `data/swarm 2.db` (all copies of files generated in
    this session; removed). A live SQLite database should not sit in a synced folder;
    the README says how to move it with `SWARM_DB_PATH`. This was not changed, since
    where the data lives is the owner's choice.
14. **The owner's own Vite (5174) is no longer running.** It was left alone throughout,
    but it is gone at the end of the session, most likely having exited during one of
    the automatic restarts Vite performs when `vite.config.ts` changes (it was edited
    three times). Nothing was lost: `npm run dev` starts both halves on the usual ports.

## Last checks

The last full gate, run after every change in this report (finished 2026-10-04 at 01:25 local time):

```bash
npm run verify
```

- `npm run check`: ESLint 0 problems; tsc clean; Vitest 15/15; production build;
  knip clean; no raw colours outside the token file; mock scan clean; contrast 94/94;
  robot catalogue check; OpenAPI, schema and README endpoint table current;
  parity traces exported; ruff and ruff format clean; mypy strict clean;
  pytest 77/77.
- `npm run test:e2e`: **42 passed** in 3.4 minutes.
- Total wall time 4 minutes 4 seconds. Exit code 0.

Bugs the final run-through found and fixed (details in `CHANGELOG.md`): runs at
a non-default swarm size were not recorded; runs were labelled with the wrong
platform; a closed tab left its run "running"; clicks printed after the events
they caused; gesture lines repeated the page name and printed no-op zooms; raw
platform ids in three pages; the Robots page was 924 px wide on a phone; editing
any Markdown file reloaded the open app; two Vite servers sharing one dependency
cache served each other stale modules; a chart colour that failed colour-vision
checks.

## Appendix: derived and unavailable specs

79 specs; generated from `data/robots.json`.

| Robot | Field | Status | Value | Why |
|---|---|---|---|---|
| Kilobot | `year` | derived | 2012 | First published at ICRA 2012 (Rubenstein, Ahler and Nagpal, 'Kilobot: a low cost scalable robot system for collective behaviors'). |
| Kilobot | `diameter_mm` | derived | 33 mm | The paper equates 10 cm with about 6 robot radii, which implies a diameter of about 3.3 cm. No fetched source states the diameter directly. |
| Kilobot | `mass_g` | unavailable | - | Not stated in the ICRA 2012 paper or on Wikipedia. |
| e-puck (v1.3) | `maker` | derived | EPFL (design), GCtronic (manufacture) | GCtronic hosts the documentation and sells the robot; the design originated at EPFL. |
| e-puck (v1.3) | `year` | unavailable | - | No fetched source states the release year. |
| e-puck (v1.3) | `Bluetooth 2.0 (LMX9838): range_m` | unavailable | - | GCtronic only notes that moving robots several metres apart slows the link; no range is stated. |
| e-puck2 | `maker` | derived | GCtronic | GCtronic documents and sells the e-puck2 (gctronic.com). |
| e-puck2 | `year` | unavailable | - | No fetched source states the release year. |
| e-puck2 | `Wi-Fi (ESP32): range_m` | unavailable | - | Wi-Fi range depends on the environment and is not published for the e-puck2. |
| e-puck2 | `Bluetooth LE (ESP32): nominal_bitrate_kbps` | derived | 1000 kbit/s | Standard Bluetooth LE PHY rate. Converted from 1 Mbit/s. |
| e-puck2 | `Bluetooth LE (ESP32): range_m` | unavailable | - | Not published for the e-puck2. |
| Thymio II (Wireless) | `onboard_compute` | unavailable | - | The product page does not name the microcontroller. |
| Thymio II (Wireless) | `year` | unavailable | - | No fetched source states the release year. |
| Thymio II (Wireless) | `diameter_mm` | derived | 112 mm | Largest footprint dimension of an 11 x 11.2 cm body. Converted from 11.2 cm. |
| Thymio II (Wireless) | `802.15.4 radio module: nominal_bitrate_kbps` | derived | 250 kbit/s | Mobsya names the 802.15.4 protocol at 2.4 GHz (quote: 'funkmodul-protokoll : 2,4 ghz, 802.15.4 protokoll'); 250 kbit/s is that band's standard rate. |
| Thymio II (Wireless) | `802.15.4 radio module: range_m` | derived | 10 m | The standard's nominal range; Mobsya does not publish one. |
| Khepera IV | `maker` | derived | K-Team | Swiss manufacturer of the Khepera series. |
| Khepera IV | `max_speed_m_s` | unavailable | - | Only K-Team's spec page states it, and that page could not be fetched with a valid certificate. |
| Khepera IV | `Wi-Fi (Gumstix module): nominal_bitrate_kbps` | unavailable | - | The sources reached say the module supports Wi-Fi and Bluetooth but not which 802.11 version. |
| Khepera IV | `Wi-Fi (Gumstix module): range_m` | unavailable | - | Not published in the sources reached. |
| Crazyflie 2.1 | `year` | unavailable | - | The product page does not state a release year. |
| Crazyflie 2.1 | `diameter_mm` | derived | 92 mm | Motor-to-motor width used as the diameter. |
| Crazyflie 2.1 | `max_speed_m_s` | unavailable | - | Bitcraze does not publish a top speed. |
| Crazyflie 2.1 | `Bluetooth LE (nRF51822): nominal_bitrate_kbps` | derived | 1000 kbit/s | Standard Bluetooth LE PHY rate. Converted from 1 Mbit/s. |
| Crazyflie 2.1 | `Bluetooth LE (nRF51822): range_m` | unavailable | - | Not published for Bluetooth LE. |
| TurtleBot3 Burger | `year` | unavailable | - | The e-manual does not state a release year. |
| TurtleBot3 Burger | `diameter_mm` | derived | 178 mm | Largest footprint dimension (width). |
| TurtleBot3 Burger | `Wi-Fi (Raspberry Pi 4): nominal_bitrate_kbps` | derived | 433000 kbit/s | Single-antenna 802.11ac at 80 MHz, the Raspberry Pi 4's Wi-Fi class. ROBOTIS does not publish a link rate. Converted from 433 Mbit/s. |
| TurtleBot3 Burger | `Wi-Fi (Raspberry Pi 4): range_m` | unavailable | - | Not published. |
| TurtleBot3 Waffle Pi | `year` | unavailable | - | The e-manual does not state a release year. |
| TurtleBot3 Waffle Pi | `diameter_mm` | derived | 306 mm | Largest footprint dimension (width). |
| TurtleBot3 Waffle Pi | `Wi-Fi (Raspberry Pi 4): nominal_bitrate_kbps` | derived | 433000 kbit/s | Single-antenna 802.11ac at 80 MHz, the Raspberry Pi 4's Wi-Fi class. ROBOTIS does not publish a link rate. Converted from 433 Mbit/s. |
| TurtleBot3 Waffle Pi | `Wi-Fi (Raspberry Pi 4): range_m` | unavailable | - | Not published. |
| Jackal UGV | `onboard_compute` | unavailable | - | Clearpath lists an onboard computer but not its model. |
| Jackal UGV | `year` | unavailable | - | The product page does not state a release year. |
| Jackal UGV | `diameter_mm` | derived | 508 mm | Largest footprint dimension (length). |
| Jackal UGV | `Wi-Fi: nominal_bitrate_kbps` | unavailable | - | Clearpath mentions Wi-Fi and Bluetooth but not the radio or standard. |
| Jackal UGV | `Wi-Fi: range_m` | unavailable | - | Not published. |
| mROBerTO | `maker` | derived | University of Toronto (CIM Lab) | Developed and documented by the lab whose page is the source. |
| mROBerTO | `diameter_mm` | derived | 16 mm | Side of a 16 x 16 mm square footprint. |
| mROBerTO | `mass_g` | unavailable | - | Not stated in the sources reached. |
| mROBerTO | `max_speed_m_s` | unavailable | - | Not stated in the sources reached. |
| mROBerTO | `battery_min` | unavailable | - | Not stated in the sources reached. |
| mROBerTO | `Bluetooth LE / ANT (nRF51422): nominal_bitrate_kbps` | derived | 1000 kbit/s | Standard Bluetooth LE PHY rate of the nRF51422's radio. Converted from 1 Mbit/s. |
| mROBerTO | `Bluetooth LE / ANT (nRF51422): range_m` | unavailable | - | Not stated in the sources reached. |
| mROBerTO | `Infrared ranging: nominal_bitrate_kbps` | unavailable | - | Not stated in the sources reached. |
| Pheeno | `year` | derived | 2016 | Introduced in the ICRA 2016 paper 'Pheeno, a versatile swarm robotic research and education platform'. |
| Pheeno | `mass_g` | unavailable | - | Not stated in the paper. |
| Pheeno | `Wi-Fi (USB adapter): nominal_bitrate_kbps` | unavailable | - | Depends on the USB Wi-Fi adapter fitted, which the paper does not specify. |
| Pheeno | `Wi-Fi (USB adapter): range_m` | unavailable | - | Not stated. |
| Zooids | `maker` | derived | Inria and Stanford University | Authors' institutions on the UIST 2016 paper. |
| Zooids | `nRF24L01+: nominal_bitrate_kbps` | derived | 2000 kbit/s | Fastest air rate of the nRF24L01+ named in the paper; the paper does not say which rate it uses. Converted from 2 Mbit/s. |
| Zooids | `nRF24L01+: range_m` | unavailable | - | Tabletop use; no range stated. |
| Elisa-3 | `maker` | derived | GCtronic | GCtronic documents and sells the Elisa-3 (gctronic.com). |
| Elisa-3 | `year` | unavailable | - | No fetched source states the release year. |
| Elisa-3 | `nRF24L01+: nominal_bitrate_kbps` | derived | 2000 kbit/s | Fastest air rate of the nRF24L01+ named on the Elisa-3 page. GCtronic adds that throughput depends on the number of robots (e.g. 250 Hz for 4 robots, 10 Hz for 100). Converted from 2 Mbit/s. |
| Elisa-3 | `Infrared local communication: nominal_bitrate_kbps` | unavailable | - | Not stated. |
| Elisa-3 | `Infrared local communication: range_m` | unavailable | - | Not stated. |
| AlphaBot2-Pi | `year` | unavailable | - | Not stated on the product page. |
| AlphaBot2-Pi | `diameter_mm` | unavailable | - | The product page shows a dimension drawing as an image; no dimensions are given in text. |
| AlphaBot2-Pi | `max_speed_m_s` | unavailable | - | Not stated; Waveshare gives only motor RPM. |
| AlphaBot2-Pi | `battery_min` | unavailable | - | Runs on user-supplied cells; no run time stated. |
| AlphaBot2-Pi | `Wi-Fi (Raspberry Pi 3): nominal_bitrate_kbps` | derived | 72000 kbit/s | Waveshare lists '802.11n wifi nic' for the Raspberry Pi 3; 72 Mbit/s is 802.11n's single-stream 20 MHz rate. Converted from 72 Mbit/s. |
| AlphaBot2-Pi | `Wi-Fi (Raspberry Pi 3): range_m` | unavailable | - | Not published. |
| AlphaBot2-Pi | `Bluetooth 4.1 (Raspberry Pi 3): nominal_bitrate_kbps` | derived | 1000 kbit/s | Bluetooth LE PHY rate. Converted from 1 Mbit/s. |
| AlphaBot2-Pi | `Bluetooth 4.1 (Raspberry Pi 3): range_m` | unavailable | - | Not published. |
| Duckiebot DB21M | `diameter_mm` | unavailable | - | Not stated in the operations manual. |
| Duckiebot DB21M | `mass_g` | unavailable | - | Not stated in the operations manual. |
| Duckiebot DB21M | `max_speed_m_s` | unavailable | - | Not stated in the operations manual. |
| Duckiebot DB21M | `battery_min` | unavailable | - | Not stated in the operations manual. |
| Duckiebot DB21M | `Wi-Fi (USB dongle): nominal_bitrate_kbps` | unavailable | - | The Wi-Fi dongle's model and standard are not stated in the manual. |
| Duckiebot DB21M | `Wi-Fi (USB dongle): range_m` | unavailable | - | Not stated. |
| RoboMaster EP | `onboard_compute` | unavailable | - | The specs page does not name the processor. |
| RoboMaster EP | `year` | unavailable | - | Not stated on the specs page. |
| RoboMaster EP | `diameter_mm` | derived | 320 mm | Largest footprint dimension (length). |
| RoboMaster EP | `Wi-Fi: nominal_bitrate_kbps` | derived | 72000 kbit/s | DJI lists 'transmission standard ieee802.11a/b/g/n'; 72 Mbit/s is 802.11n's single-stream 20 MHz rate. DJI's own 'max live view bitrate 6 mbps' is a video setting, not the link ceiling. Converted from 72 Mbit/s. |
| Pololu 3pi+ 32U4 (Standard) | `year` | unavailable | - | Not stated on the product page. |
| Pololu 3pi+ 32U4 (Standard) | `mass_g` | unavailable | - | Not stated on the product page. |
| Pololu 3pi+ 32U4 (Standard) | `battery_min` | unavailable | - | Runs on user-supplied AAA cells; no run time stated. |
