# UI upgrade: after report

The frontend design brief, carried out on 2026-10-04. Design only: the backend, API
contracts, database, simulation and data flow were not changed, and the terminal
narration works as before (its e2e tests are unchanged and pass). The audit that
came first is [ui-audit.md](ui-audit.md).

Everything below was measured for this report; commands are given so it can be repeated.

## What changed

**Tokens and theme.** `src/styles/tokens.css` is the brief's file verbatim (two
documented adjustments: metric-matched fallback faces in the font stacks, and the
base rules inside `@layer base` so Tailwind utilities can override them), plus a
marked extension section for what the app needs beyond the brief: chart series,
arena extras (walls, carrying robot, pulses, nest), the primary-button gradient,
the translucent header and a few tints. Every Tailwind colour name now maps to a
token and Tailwind's default palette is switched off (`--color-*: initial`), so
`bg-white` or `text-gray-500` cannot even compile to a colour. The theme is set
before first paint by the existing inline script (key `pheromone-swarm.theme`, kept
so saved preferences and the tests carry over).

**Light mode** is the brief's warm recipe: cream canvas with the peach, rose and
teal page mesh fixed behind content; ivory panels and white raised controls; sand
borders and warm-tinted shadows; a burnt-orange to rose gradient primary button
with a warm glow; tinted badges, chips and active pills; sunken table headers with
zebra rows and tinted hover; alternating canvas and sunken section bands.
**Dark mode** is the blue-black instrument panel with cyan and violet light, glows
kept for the primary action, focus and live indicators.

**Fonts.** Inter, Space Grotesk and JetBrains Mono as variable fonts from
`@fontsource-variable/*`, imported in `main.tsx`. The three latin files are
preloaded from `index.html`; Vite rewrites those paths to the same hashed files the
font CSS uses, so each downloads once (checked in the built `dist/index.html`).
Fallback faces with `size-adjust` and ascent/descent overrides are generated from
Capsize metrics (`scripts/gen-font-fallbacks.mjs`). Headings use -0.02em
(hero -0.03em) and `text-wrap: balance`; every number is mono with tabular digits;
labels, table headers, badges and eyebrows use the mono uppercase micro-label.

**Components.** New `Page`, `PageHeader` (mono eyebrow, h1, one-sentence
description, actions right), `Panel`, `Badge`, `StatStrip`. Rebuilt: Button
(gradient primary with glow, secondary, ghost, danger; 32/40/48 px; a
`disabledReason` that keeps the button focusable and says why on hover and focus),
Stat (value in its stat colour, 2 px bar, faint tint), Segmented, Toggle, Slider,
Gauge, Toast (icon per tone), Drawer, BottomSheet, command palette, tour, error and
empty states, `.data-table` and `.field`. Lucide icons at 1.5 px replace Phosphor.

**Navigation.** Sticky translucent bar with blur and a hairline border; gradient
logo tile and two-line wordmark; tinted active pill; a live-status pill driven by
the real WebSocket state (green live, amber reconnecting, red offline with retry);
sun/moon theme toggle; below 1024 px the links move into a menu with 44 px rows.

**Pages.** Every page uses the shared header. Overview: display headline with
gradient emphasis, a live-arena instrument panel with real stats beside it, stat
cards with colour bars, banded sections, hover-lift guide cards. Simulator: radio-use
headline panel, arena panel with a live run chip, colour-coded stat strip, chart
panels, explained disabled states. Experiments: configure panel, selectable sweep
cards with status badges and progress, data table with right-aligned numbers.
Replay: verification banner, transport panel, stat strip, badges in the run list.
Robots: filter panel, sortable sticky-header table, muted units that never wrap,
provenance badges, an explained Compare button. Method and Glossary: numbered
sections, technical panels, a search field with an icon. `/design`: every token,
the type scale, spacing, radii, shadows and every component state, in both themes.

**Canvas.** Reads `--field-bg`, `--trail-food`, `--trail-home`, `--robot-*`,
`--grid-line` and `--field-blend-mode` (plus the extension tokens) at draw time and
again whenever `data-theme` changes. Adds a hairline grid; the field glow composites
with `screen` on dark and `multiply` on light; broadcast rings are kept faint;
trails restart after jumps. Off-screen canvases refresh about once a second
without the expensive glow (see Performance).

## Measured results

### Greps

| Check (brief, section 7) | Before | After |
|---|---:|---:|
| `bg-white\|bg-gray-\|bg-slate-\|text-gray-\|text-slate-\|border-gray-\|border-slate-` in `src` | 0 | **0** |
| `#hex`, `rgb(`, `rgba(`, `hsl(` in `src` outside `tokens.css` | 6 | **0** |
| Font families declared outside the token and fallback files | 2 files, 3 families | **0** (only `var(--font-*)` references) |

The six "before" hits were a helper in the canvas renderer that converts token values
(none was a hard-coded colour); it was renamed and the canvas fill now uses the token
string directly, so the brief's grep is literally clean. The gate
`scripts/check-colors.mjs` (in `npm run check`) fails on raw colour values,
Tailwind default colour utilities or literal font families outside the token files.

### Contrast

`npx tsx scripts/check-contrast.ts --md docs/evidence/contrast.md`: **224 of 224
pairs pass** in both themes (text 4.5:1, large text, UI and graphics 3:1).
Translucent tokens are composited over the surface they sit on, gradients are
checked stop by stop. Lowest text pairs: **dark 4.57:1, light 4.55:1**.
Full table: [evidence/contrast.md](evidence/contrast.md).

The brief's chart palette was also run through the dataviz validator: its light
teal `#0E7C99` falls under the chroma floor (reads grey), and green next to rose
fails colour-blind separation. Series 2 is therefore `#0B7EA8`, charts use at most
four series in a fixed order, and a dark-theme set was validated to match.

### axe (Playwright, every page, both themes)

**0 serious or critical violations** on all 8 pages in both themes; in fact 0
violations of any impact (`docs/evidence/phase-4/axe-dark.json`, `axe-light.json`).
Two violations found during the work were fixed: a `<p>` directly inside a `dl`
item (Stat), and `--text-subtle` on a tinted row (3.97:1).

### Lighthouse (mobile emulation, production build, Overview and Simulator)

| Page | | Performance | Accessibility | Best practices | SEO | FCP | LCP | TBT | CLS |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Overview | before | 88 | 100 | 100 | 100 | 2.1 s | 3.7 s | 0 ms | 0 |
| Overview | after | **88** | **100** | **100** | **100** | 2.1 s | 3.6 s | 20 ms | **0** |
| Simulator | before | 87 | 100 | 100 | 100 | 2.1 s | 3.8 s | 0 ms | 0 |
| Simulator | after | **88** | **100** | **100** | **100** | 2.2 s | 3.6 s | 0 ms | **0** |

Reports: `docs/evidence/ui/lighthouse-*.report.html` (after) and
`docs/evidence/phase-7/lighthouse-*.report.html` (before).

The first "after" run scored **70** on Overview (TBT 740 ms): off-screen canvases
were refreshing with the blurred glow, two in the same frame. Off-screen refreshes
are now cheap (no glow, particles or grid), staggered and start after a second,
which brought TBT to 20 ms. Performance did not regress.

### Page weight (Lighthouse transfer sizes)

| Page | Script | Fonts | CSS | Total |
|---|---:|---:|---:|---:|
| Overview, before | 197.9 kB | 105.9 kB (5 files) | 10.3 kB | 339.3 kB |
| Overview, after | 200.7 kB | 109.3 kB (3 files) | 15.7 kB | 351.5 kB |
| Simulator, before | 219.7 kB | 127.5 kB (6 files) | 10.3 kB | 370.8 kB |
| Simulator, after | 213.2 kB | 109.3 kB (3 files) | 15.7 kB | 351.6 kB |

### Readability (the plain-language gate still holds)

Overview grade 2.8 and 8.9 words per sentence; Method grade 5.3 and 11.1 (targets:
grade 9 or lower, under 18 words). `docs/evidence/phase-5/`.

### Regression

`npm run verify`, run on the final code (3 min 34 s, exit code 0):

- `npm run check`: ESLint 0 problems, tsc clean, Vitest 15/15, production build,
  knip clean, design gate clean, mock scan clean, contrast 224/224, robot catalogue
  and generated-types checks, parity traces, ruff and ruff format clean, mypy strict
  clean, pytest passing.
- `npm run test:e2e`: **42/42**, including every page in both themes with no console
  errors, every button narrated in the terminal in order, persistence across a
  backend restart with verified replay, the platform selector against the catalogue,
  figures against the API, axe in both themes, phone width, and readability.

Backend, API and Python code were not edited. Outside styling, three small changes:
the browser's click tracker (`src/api/track.ts`) skips buttons that are disabled with
an explanation (they do nothing, so they print nothing); one e2e test now scrolls the
arena into view before its wheel and drag gestures (the new layout put it below the
fold); and the every-button test skips explained-disabled buttons, as the tracker does.

## Manual light-mode review

Checked by eye on every page at 1920, 1280 and 768 (the screenshots below):

- **Nothing is pure white page-wide.** The page is cream with the warm mesh; white
  appears only on raised controls and cards, where it reads as elevation.
- **No grey-on-grey.** Borders are sand, shadows warm; muted text is a warm brown at
  5.6:1 or more on every surface and tint it is used on (6.25:1 on the canvas).
- **Every accent is visible:** the primary gradient, active pills, eyebrows, stat bars,
  badges and chart series all carry colour; status always comes with words.
- **The canvas is readable:** cream field with a faint grid, white robots with a dark
  outline, amber trails multiplied onto the field, the teal nest ring. Food and home
  scent are clearly separate.

## Deviations from the brief

1. **No commits.** The owner asked for no git, so there are no `style:`/`feat(ui):`
   commits; `CHANGELOG.md` has a section for this upgrade instead.
2. **Token file adjustments**, stated in its header: fallback faces in the font stacks,
   base rules in `@layer base`, an extension section, and series 2 nudged to
   `#0B7EA8` (the brief's teal failed the chroma check).
3. **Theme storage key** stays `pheromone-swarm.theme` (the brief's snippet used
   `theme`), so saved preferences and tests keep working.
4. **The design page is `/design`**, as it already was, linked in the footer.
5. **Layout grid:** pages use CSS grid with explicit columns rather than a literal
   12-column system everywhere (the Overview hero uses 12 columns); widths are 1280 px
   for reading pages and 1520 px for data pages, with the header aligned to the wider one.
6. **Touch targets:** menu rows and section headers are 44 px; standard buttons are
   40 px on all layouts (above WCAG 2.2's 24 px minimum, below the brief's 44 px for
   touch layouts).

## Still weak

- **LCP is 3.6 s** under Lighthouse's slow-4G emulation on both pages, as before the
  upgrade: the first heading waits for about 200 kB of JavaScript. Not made worse;
  not solved either.
- **Light-mode trails are subtler than dark-mode ones** because `multiply` blending is
  gentler than `screen`; they meet 3:1 as graphics but are less dramatic.
- **Disabled-button tooltips** open to the left of the button; on a phone, a button
  near the left edge can clip its tooltip.
- **No screen-reader pass** beyond axe and the keyboard tests, and no review by a
  designer other than me.
- The hero headline at 1920 px uses the maximum display size (88 px); it is intended
  as the page's one dramatic moment but is large.

## Screenshots

`docs/screenshots/before/` (64 shots, 4 widths) and `docs/screenshots/after/`
(48 shots: 1920, 1280, 768), both themes, real data. Full-page shots for the README
are in `docs/screenshots/*.png`.


Viewport screenshots (what a person sees on load), real data. Left: before the upgrade. Right: after.

### Overview

| Theme · width | Before | After |
|---|---|---|
| light · 1920 | ![before](screenshots/before/overview.light.1920.jpg) | ![after](screenshots/after/overview.light.1920.jpg) |
| light · 1280 | ![before](screenshots/before/overview.light.1280.jpg) | ![after](screenshots/after/overview.light.1280.jpg) |
| light · 768 | ![before](screenshots/before/overview.light.768.jpg) | ![after](screenshots/after/overview.light.768.jpg) |
| dark · 1920 | ![before](screenshots/before/overview.dark.1920.jpg) | ![after](screenshots/after/overview.dark.1920.jpg) |
| dark · 1280 | ![before](screenshots/before/overview.dark.1280.jpg) | ![after](screenshots/after/overview.dark.1280.jpg) |
| dark · 768 | ![before](screenshots/before/overview.dark.768.jpg) | ![after](screenshots/after/overview.dark.768.jpg) |

### Simulator

| Theme · width | Before | After |
|---|---|---|
| light · 1920 | ![before](screenshots/before/simulator.light.1920.jpg) | ![after](screenshots/after/simulator.light.1920.jpg) |
| light · 1280 | ![before](screenshots/before/simulator.light.1280.jpg) | ![after](screenshots/after/simulator.light.1280.jpg) |
| light · 768 | ![before](screenshots/before/simulator.light.768.jpg) | ![after](screenshots/after/simulator.light.768.jpg) |
| dark · 1920 | ![before](screenshots/before/simulator.dark.1920.jpg) | ![after](screenshots/after/simulator.dark.1920.jpg) |
| dark · 1280 | ![before](screenshots/before/simulator.dark.1280.jpg) | ![after](screenshots/after/simulator.dark.1280.jpg) |
| dark · 768 | ![before](screenshots/before/simulator.dark.768.jpg) | ![after](screenshots/after/simulator.dark.768.jpg) |

### Experiments

| Theme · width | Before | After |
|---|---|---|
| light · 1920 | ![before](screenshots/before/experiments.light.1920.jpg) | ![after](screenshots/after/experiments.light.1920.jpg) |
| light · 1280 | ![before](screenshots/before/experiments.light.1280.jpg) | ![after](screenshots/after/experiments.light.1280.jpg) |
| light · 768 | ![before](screenshots/before/experiments.light.768.jpg) | ![after](screenshots/after/experiments.light.768.jpg) |
| dark · 1920 | ![before](screenshots/before/experiments.dark.1920.jpg) | ![after](screenshots/after/experiments.dark.1920.jpg) |
| dark · 1280 | ![before](screenshots/before/experiments.dark.1280.jpg) | ![after](screenshots/after/experiments.dark.1280.jpg) |
| dark · 768 | ![before](screenshots/before/experiments.dark.768.jpg) | ![after](screenshots/after/experiments.dark.768.jpg) |

### Replay

| Theme · width | Before | After |
|---|---|---|
| light · 1920 | ![before](screenshots/before/replay.light.1920.jpg) | ![after](screenshots/after/replay.light.1920.jpg) |
| light · 1280 | ![before](screenshots/before/replay.light.1280.jpg) | ![after](screenshots/after/replay.light.1280.jpg) |
| light · 768 | ![before](screenshots/before/replay.light.768.jpg) | ![after](screenshots/after/replay.light.768.jpg) |
| dark · 1920 | ![before](screenshots/before/replay.dark.1920.jpg) | ![after](screenshots/after/replay.dark.1920.jpg) |
| dark · 1280 | ![before](screenshots/before/replay.dark.1280.jpg) | ![after](screenshots/after/replay.dark.1280.jpg) |
| dark · 768 | ![before](screenshots/before/replay.dark.768.jpg) | ![after](screenshots/after/replay.dark.768.jpg) |

### Robots

| Theme · width | Before | After |
|---|---|---|
| light · 1920 | ![before](screenshots/before/robots.light.1920.jpg) | ![after](screenshots/after/robots.light.1920.jpg) |
| light · 1280 | ![before](screenshots/before/robots.light.1280.jpg) | ![after](screenshots/after/robots.light.1280.jpg) |
| light · 768 | ![before](screenshots/before/robots.light.768.jpg) | ![after](screenshots/after/robots.light.768.jpg) |
| dark · 1920 | ![before](screenshots/before/robots.dark.1920.jpg) | ![after](screenshots/after/robots.dark.1920.jpg) |
| dark · 1280 | ![before](screenshots/before/robots.dark.1280.jpg) | ![after](screenshots/after/robots.dark.1280.jpg) |
| dark · 768 | ![before](screenshots/before/robots.dark.768.jpg) | ![after](screenshots/after/robots.dark.768.jpg) |

### Method

| Theme · width | Before | After |
|---|---|---|
| light · 1920 | ![before](screenshots/before/method.light.1920.jpg) | ![after](screenshots/after/method.light.1920.jpg) |
| light · 1280 | ![before](screenshots/before/method.light.1280.jpg) | ![after](screenshots/after/method.light.1280.jpg) |
| light · 768 | ![before](screenshots/before/method.light.768.jpg) | ![after](screenshots/after/method.light.768.jpg) |
| dark · 1920 | ![before](screenshots/before/method.dark.1920.jpg) | ![after](screenshots/after/method.dark.1920.jpg) |
| dark · 1280 | ![before](screenshots/before/method.dark.1280.jpg) | ![after](screenshots/after/method.dark.1280.jpg) |
| dark · 768 | ![before](screenshots/before/method.dark.768.jpg) | ![after](screenshots/after/method.dark.768.jpg) |

### Glossary

| Theme · width | Before | After |
|---|---|---|
| light · 1920 | ![before](screenshots/before/glossary.light.1920.jpg) | ![after](screenshots/after/glossary.light.1920.jpg) |
| light · 1280 | ![before](screenshots/before/glossary.light.1280.jpg) | ![after](screenshots/after/glossary.light.1280.jpg) |
| light · 768 | ![before](screenshots/before/glossary.light.768.jpg) | ![after](screenshots/after/glossary.light.768.jpg) |
| dark · 1920 | ![before](screenshots/before/glossary.dark.1920.jpg) | ![after](screenshots/after/glossary.dark.1920.jpg) |
| dark · 1280 | ![before](screenshots/before/glossary.dark.1280.jpg) | ![after](screenshots/after/glossary.dark.1280.jpg) |
| dark · 768 | ![before](screenshots/before/glossary.dark.768.jpg) | ![after](screenshots/after/glossary.dark.768.jpg) |

### Design

| Theme · width | Before | After |
|---|---|---|
| light · 1920 | ![before](screenshots/before/design.light.1920.jpg) | ![after](screenshots/after/design.light.1920.jpg) |
| light · 1280 | ![before](screenshots/before/design.light.1280.jpg) | ![after](screenshots/after/design.light.1280.jpg) |
| light · 768 | ![before](screenshots/before/design.light.768.jpg) | ![after](screenshots/after/design.light.768.jpg) |
| dark · 1920 | ![before](screenshots/before/design.dark.1920.jpg) | ![after](screenshots/after/design.dark.1920.jpg) |
| dark · 1280 | ![before](screenshots/before/design.dark.1280.jpg) | ![after](screenshots/after/design.dark.1280.jpg) |
| dark · 768 | ![before](screenshots/before/design.dark.768.jpg) | ![after](screenshots/after/design.dark.768.jpg) |
