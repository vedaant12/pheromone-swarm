# UI audit (before the design upgrade)

Date: 2026-10-04. Scope: the frontend's look and feel only. The backend, API,
database, simulation and terminal narration are out of scope and were not changed.

**Baseline:** `npm run verify` green before any change (all static checks, 42/42 e2e).

**Screenshots:** every route, dark and light, at 1920×1080, 1440×900, 1280×720 and
768×1024 (viewport shots, real data from a snapshot of the working database):
`docs/screenshots/before/<page>.<theme>.<width>.jpg`, 64 files.

## 1. Root cause of "plain white"

The brief's greps, run on `src/`:

| Grep | Hits |
|---|---:|
| `bg-white\|bg-gray-\|bg-slate-\|text-gray-\|text-slate-\|border-gray-\|border-slate-` | **0** |
| `#hex`, `rgb(`, `rgba(`, `hsl(` outside `src/styles/tokens.css` | **6**, all in `src/sim/render.ts` (lines 70–84, 169): a helper that turns token values into `rgb()` strings for the canvas. No hard-coded colour. |
| Canvas drawing code with literal colours | **0** (the renderer reads CSS variables; but alpha levels and the blend mode are chosen in code by `pal.dark`, not by tokens) |

So the plainness does not come from stray Tailwind greys. It comes from the
**token values and how components use them**:

- The light palette is low-chroma beige and grey: page `#f6f2ea`, surfaces `#fffcf6`
  and `#ffffff`, borders `#e2dbcd`, text `#1d1a15`. There is no saturated hue except
  the canvas and two small accents (`--accent-food`, `--accent-home`).
- The primary action is ink on paper (`bg-fg text-bg`, `Button.tsx:18`), so the most
  important button on every page is a black block in light mode and a white block in dark.
- Selected states reuse the same ink fill (`Segmented.tsx`, chip buttons in
  `Experiments.tsx`), so "selected", "primary" and "pressed" all look identical.
- Every surface is the same flat colour with a 1 px grey-beige border; there is no
  page background, no section rhythm, no elevation contrast.
- Dark mode is a green-black (`#0b100f`) with no signature accent; it reads as a
  generic dark theme rather than an instrument panel.

## 2. Defects by category

### Typography
- Static font files at three weights each (`src/styles/fonts.css`, `public/fonts/`);
  no variable axes, so in-between weights are faked or unavailable.
- Font family names are declared twice (`fonts.css` and the `@theme` block in
  `src/index.css:27-29`); no metric-adjusted fallbacks, so text reflows when fonts swap.
- Headings use `letter-spacing: -0.01em` (`index.css:72`): loose for a display face.
- A fixed type scale in px (`tokens.css` `--text-xs … --text-4xl`); no fluid hero or
  page-title sizes, so the hero headline is the same size at 1280 and 1920.
- No micro-label style: stat labels, table headers and badges are sentence-case
  14 px grey (`Stat.tsx`, `Robots.tsx` thead, `Experiments.tsx` thead), so labels
  compete with values.
- Paragraph measure is set only on some blocks (`.measure`); others run 100+ characters.

### Spacing and layout
- Page containers are `max-w-[1520px]` with `px-4 sm:px-6` (all pages): content runs
  very wide at 1920 and padding is cramped at 1440+.
- No shared page header: each page builds its own title block (`Simulator.tsx:665`,
  `Experiments.tsx`, `Replay.tsx:338`, `Robots.tsx`), with different spacing and the
  primary action in different places.
- Panels repeat `rounded-[var(--radius-lg)] border border-line bg-surface p-4 shadow-1`
  by hand in about 30 places with drifting padding (p-3, p-4, p-5).

### Hierarchy
- No eyebrow or section labels; every card title is the same weight as body text.
- One primary action per page is not enforced: Simulator shows five equal-weight
  buttons (Run, Step, Restart, Save run, Tour) except for the ink fill on Run.
- Overview "short answer" cards are three identical boxes; the key figure does not
  stand out from the explanation.

### Colour
- Only two accent hues in the whole UI (amber food, blue home). Links, active nav,
  selected chips and primary buttons share ink colours.
- Status colours are used as text only, with no tinted chip backgrounds.

### Light mode
- Page, panel and raised surfaces differ by 2–4% lightness; elevation is invisible.
- Borders are grey-beige on beige; the canvas field (`--canvas-bg #fbf8f2`) is almost
  the page colour, so the arena looks empty until trails form.
- Shadows are near-invisible (`--shadow-1: 0 1px 2px #3b2f1a14`).

### Controls
- Heights vary: 32 px (`Button sm`), 36 px (selects in Replay and arena tools),
  40 px (`Button md`, most selects), 44 px (section headers). No 48 px size.
- Selects are native with a thin border; inputs (Seed, arena tool x/y) have a
  different radius from selects.
- Disabled buttons fade to 40–50% with no explanation (Save run, Compare).
- Icons come from Phosphor at mixed weights (`regular`, `fill`) in 11 files.

### Tables
- Header row is the same background as rows; no sticky header; numbers are left-aligned
  and wrap with their units at 768 px (`Robots.tsx` Size, Mass, Top speed).
- No zebra striping or row hover in Experiments; Robots has hover only.

### Charts
- Series colours come from `--chart-*` (validated), but gridlines use `--chart-grid`
  at full strength in light mode; axis labels are 11 px with no unit.
- Tooltips are plain boxes without elevation.

### Navigation and branding
- The logo is two overlapping dots and a single-line name; the active nav item is a
  bordered white pill in light mode.
- At 768 px the nav scrolls sideways (links hidden behind a fade) instead of collapsing
  to a menu; the "Live" chip is a dot and a word with no container.

### Empty, loading and error states
- Skeletons exist and match layouts; empty states have an icon and an action.
  The "No sweeps yet" ant-trail illustration uses ink circles only (no colour).

## 3. Top 10 fixes, in order of impact

1. **New token file** (the brief's palette): cream canvas with a peach/rose/teal page
   mesh in light; blue-black instrument panel with cyan and violet in dark. Map every
   Tailwind colour name to it.
2. **Primary action colour**: gradient button with glow (burnt orange to rose in light,
   cyan in dark), distinct from selected and secondary states.
3. **Shared page header** (mono eyebrow, h1, one-sentence description, primary action
   on the right) on every page, inside a consistent max-width container.
4. **Variable fonts with metric-adjusted fallbacks**, fluid display and h1 sizes,
   tighter heading tracking, mono uppercase micro-labels for labels and table headers.
5. **Navigation**: sticky translucent bar with blur, logo tile and two-line wordmark,
   tinted active pill, a real live-status pill, sun/moon toggle, a menu below 768 px.
6. **Panels and stat strips**: one `Panel` component; stat cells with their own colour,
   a 2 px top bar and a faint tint; hover lift on interactive cards.
7. **Light-mode canvas**: a warm field background, faint grid, trails blended with
   `multiply` (light) or `screen` (dark) from a token, robots with a contrasting outline.
8. **Controls**: one height scale (32/40/48), form controls on raised surfaces with the
   3:1 input border, tinted selected states, disabled controls that say why.
9. **Tables**: sunken sticky header with micro-labels, zebra rows, tinted hover,
   right-aligned tabular numbers with muted units that never wrap.
10. **One icon set** (Lucide, 1.5 px stroke) and a colour gate in `npm run check` that
    fails on raw colours or default Tailwind colour utilities.
