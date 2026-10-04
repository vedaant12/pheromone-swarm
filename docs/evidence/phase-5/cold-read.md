# Cold-read checklist

The brief's test: could a friend outside robotics answer *what is this, why does
it matter, and what should I click?* from the pages alone.

**How this was checked.** This is a self-check against the text the pages render
(read from the running app on 2026-10-04 and the screenshots in
`docs/screenshots/`), not a session with an outside reader. No outside reader was
tested; that is listed as unverified in `REPORT.md`.

## 1. What is this?

Answered on the first screen of **Overview**, without scrolling:

- Heading: "Can a robot swarm share its scent map over a small radio?"
- First paragraph: robots find food "the way ants do, with scent trails"; the
  trails "live on a shared digital map"; every robot "keeps telling its
  neighbours what it smells"; and the one question, whether each number squeezed
  to 8 bits "fits inside a real robot's radio".
- The live simulation beside it, with a caption explaining the colours (amber
  food trail, blue way home, each pulse a radio message).

**Method → The question** repeats it in two short paragraphs.

## 2. Why does it matter?

- **Method → Why it matters** opens with the walkie-talkie analogy: only one
  person talks at a time, so the more people talk, the less airtime each gets;
  robot radios are slow and shared, so message size matters.
- **Overview → The short answer** gives the size of one message at full
  precision and at 8 bits, and how busy a real Crazyflie 2.1 radio would be, all
  computed from the parameters and the robot catalogue, plus the slowest radio in
  the catalogue going over 100% at float32 ("over 100% means messages are lost").
- **Overview → Does squeezing cost the swarm anything?** reports the latest
  saved sweep in words, or says plainly that none has been run yet and links to
  run one.

## 3. What should I click?

- Overview's hero has two buttons: **Open the simulator** and **How it works**.
- **Overview → Where to go next** has one card per page saying what it does
  and what to click first, for example Simulator: "Click first: Robot platform,
  then Run"; Experiments: "Click first: Run sweep".
- The Simulator offers a 30-second **Tour** (first visit, replayable from the
  toolbar) that points at the platform selector, the bit-depth slider, Run,
  the headline and the arena.
- `?` opens the shortcuts and gestures sheet on every page; terms with a dotted
  underline open their glossary definition on hover or focus.

## Jargon check

Every technical term on Overview and Method is glossed where it first appears
or linked to the glossary: float32, bit depth, quantisation, comms radius, send
rate, tick, coverage, bandwidth, radio use, seed, path integration, pheromone.

## Readability

Measured by `e2e/readability.spec.ts` on the plain layer (paragraphs and list
items; the closed "For the technical reader" boxes excluded):

| Page | Flesch-Kincaid grade | Words per sentence | Reading ease |
|---|---:|---:|---:|
| Overview | 2.7 | 8.6 | 91.0 |
| Method | 5.3 | 11.1 | 77.2 |

Targets: grade 9 or below, under 18 words per sentence. Scores:
`readability-overview.json`, `readability-method.json`.
