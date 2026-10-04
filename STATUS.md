# Status ledger

Working mode (set by the project owner): **no git**. All changes are made in place
in this folder, all phases in one pass, no pause between phases. Where the brief
says "commit" or "tag", the equivalent entry is in `CHANGELOG.md`.

| Phase | State | Evidence |
|---|---|---|
| 0 Audit | done | `AUDIT.md`, `docs/evidence/phase-0/` |
| 1 Backend | done | `docs/evidence/phase-1/` (API tests, parity), `docs/BACKEND.md` |
| 2 Robot data + bandwidth model | done | `docs/evidence/phase-2/` (data quality, bandwidth tests), `data/robots.json` |
| 3 Terminal narration | done | `docs/evidence/phase-3/terminal-session.txt`, e2e `narration.spec.ts` |
| 4 Design system | done | `docs/evidence/phase-4/` (contrast, axe), `/design` page, `design-system/pheromone-swarm/MASTER.md` |
| 5 Plain language | done | `docs/evidence/phase-5/` (readability scores) |
| 6 Motion and gestures | done | `docs/evidence/phase-6/perf.md` |
| 7 Hardening | done | `docs/evidence/phase-7/` (Lighthouse, audits, e2e screenshots), `docs/paper/` |
| UI upgrade (design brief) | done | `docs/ui-audit.md`, `docs/ui-after-report.md`, `docs/screenshots/before/`, `docs/screenshots/after/`, `docs/evidence/contrast.md`, `docs/evidence/ui/` |

Final state and anything unverified: `REPORT.md`.

## Blockers

None.

## Deviations from the brief

1. **No git, no commits or tags** (owner's instruction). `CHANGELOG.md` replaces the
   commit history; `docs/paper/manifest.json` records "not a git repository" where
   the brief asks for a commit hash.
2. **The final run-through used `npm run dev` with the web half on 5176**
   (`SWARM_WEB_PORT=5176`), because the owner's own Vite was already serving 5174
   from a VS Code terminal and was left running. The backend ran on its normal 8787
   with a fresh `data/swarm.db` and `logs/`. `node_modules/.vite` was not deleted,
   since that Vite was using it. The e2e suite repeats the clean start on every run
   (own backend on 8788, fresh database, own Vite on 5175).
3. **The "manual pass" in the in-app browser** ran with the pane hidden, which pauses
   animation frames, so the simulation only advanced in the headless Playwright runs.
   Navigation, settings, dialogs, shortcuts, the theme toggle, the sweep and the robot
   drawer were exercised by hand and checked against the terminal.
4. **The owner's Vite on 5174 was left alone but had exited by the end of the session**,
   most likely during an automatic restart after `vite.config.ts` changed. `npm run dev`
   now starts both halves on the normal ports.

## Assumptions made

1. Frontend port 5174, backend 8787 (the brief's ports).
2. The Python sweep did not exist at the audit; it was built in Phase 1 on `python/sim/`.
3. Physical units: one tick is 0.05 s and one cell is 0.05 m (`assumptions.tickSeconds`,
   `assumptions.cellSizeM`). Robot speeds and radio ranges from the catalogue are
   converted with these.
4. A radio delivers `channelEfficiency` = 0.5 of its nominal bitrate
   (`assumptions.channelEfficiency`). Nominal rates are ceilings, not throughput.
5. Frame overhead is 15 bytes: a 13-byte header plus a 2-byte CRC (`assumptions.headerBits`,
   derived from the wire format).
6. A receiver knows roughly where a message came from (`assumptions.senderBearingKnown`),
   which recruitment uses to turn toward the sender.
7. Radio ranges above 60 cells (3 m) are clamped to 60 cells so neighbourhoods stay
   local in a 6 m × 4 m arena; the robot's drawer and the platform notes say so.
8. Infrared and wired links are modelled as the same shared channel as radios.
9. For the paper, each platform supplies only its radio (bitrate and range); robot
   speed is held at the default so the radio is the only difference between platforms.
10. Robots whose speed is not published use the default speed in the simulator.
