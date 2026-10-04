# The simulation

How the simulator works in detail: its wire format, the TypeScript ↔ Python
parity guarantee, and the modelling choices made when it was first built. For
the plain-language version, open the **Method** page in the app.

Physics and presets live in one file, `shared/sim_params.json`, validated by
Pydantic (`python/sim/schema.py`, the source of truth) and mirrored by zod
(`src/sim/paramsSchema.ts`). Both engines read it; neither hard-codes a
physical constant.

## Parity: one simulation, two languages

The browser runs the TypeScript engine (`src/sim/`); sweeps and the paper run
the Python engine (`python/sim/`). `npm run traces` records TypeScript runs and
`python/tests/test_parity.py` replays them in Python, tick by tick.

### What the parity test checks

For six cases (two-patch arena 3,000 ticks; walled corridor 2,000; scattered
patches with 4-bit quantisation at 5 Hz, 2,000; 50-robot crowd 1,500; a
bandwidth-limited float32 radio, 1,500; and a run with replayed arena edits,
2,400), plus the headline sweep (3 seeds × 2 swarm sizes), it runs
the Python engine with the same preset, seed and overrides as the TS trace and
compares every tick:

- robot x, y, heading and state: within rtol 1e-5 (in practice the maximum
  difference is exactly 0)
- food delivered, trips, food left, message count, tx and rx bytes: exact
- a CRC-16 chained over every byte of every message sent that tick: exact, so
  both sides put byte-identical messages on the wire
- food and home field sums and means: rtol 1e-5 (NumPy sums pairwise, so the
  last bits of a 9,600-cell sum differ from a sequential loop)

## How bandwidth is measured

There is no bandwidth formula anywhere. Each tick, robots whose send slot falls
on that tick extract their real 2 × 5 × 5 patch, quantise it, bit-pack it and
serialise it into a binary frame:

```
offset size field          type
0      2    robot_id       u16 LE
2      4    seq            u32 LE
6      4    tick           u32 LE
10     1    flags          u8     bits 0-1 type (raw/full/delta), bits 4-7 quantBits-1
11     2    model_version  u16 LE
13     n    payload               bit-packed codes, MSB first
13+n   2    crc16          u16 LE CRC-16/CCITT-FALSE over bytes [0, 13+n)
```

At 8 bits a frame is 15 + 50 = 65 bytes. **Delivered bytes** (the headline
metric) count each frame once per neighbour in range. **Transmitted bytes**
count each frame once.


Since the upgrade the radio channel is modelled too. Each tick a robot's local
channel carries its own frame plus its neighbours' frames. When that load `D`
exceeds the capacity `C = bitrate × 1000 × channelEfficiency × tickSeconds`
bits, each copy is delivered with probability `C / D`, drawn from a separate
channel random stream seeded with `seed ^ 0x9E3779B9`, so drops are
deterministic and identical in both engines. Float32 frames (flag bit 2) carry
the raw 32-bit values: 215 bytes for a 5 × 5 patch, against 65 at 8 bits.

## Modelling choices (step 1)

Choices made where the brief left something open.

1. **No existing codebase was supplied**, so the "existing" TypeScript app
   (engine, renderer, store, pages, components) was written in step 1 to match
   the brief's description, with the bandwidth flaw fixed from the start.
2. **Grid** 120 × 80 cells, 20 ticks per second. Since the upgrade a cell is 5 cm
   and a tick 50 ms (`assumptions.cellSizeM`, `assumptions.tickSeconds`), so the
   arena is 6 m × 4 m.
3. **Primary bandwidth metric** is delivered bytes: one copy of a frame per
   neighbour in range when it was sent, as the brief describes ("sends it to
   each neighbour"). Transmitted bytes (one copy per frame, a broadcast medium)
   are logged alongside.
4. **Neighbours** are found on positions at the start of the tick, and messages
   reach them within the same tick (latency comes in step 5).
5. **Send schedule**: a robot sends on tick t when
   `floor((t+id+1)·msgHz/tickHz) > floor((t+id)·msgHz/tickHz)`, which gives
   exactly `msgHz` sends per second, phase-staggered by robot id. A robot with
   no neighbours still transmits (counted in tx, zero in rx).
6. **Patches** are centred on the robot's cell (`floor(x), floor(y)`); patch
   sizes are odd (3, 5, 7, 9). Out-of-grid cells read 0.
7. **Normalisation** uses a fixed scale `fields.normScale = 10`, equal to the
   channel maximum, so normalised values never clip.
8. **Quantisation** is uniform over [0, normScale] with 2^bits − 1 steps and
   round-half-up (`floor(v·L + 0.5)`) on both sides.
9. **Byte order** is little-endian; the checksum is CRC-16/CCITT-FALSE.
10. **Deposit rule** (from the brief): only robots on the confirmed return trail
    deposit. Food scent fades with time since pickup.
11. **Home-scent deposit (added in step 1)**: it scales with the fraction of the
    way home the robot has covered (from path integration), and is laid only
    on new ground. A first version that grew with elapsed time created a
    return-side feedback loop: loaded robots dawdling near the food laid strong
    home scent there and trapped other returning robots, the mirror image of the
    outbound bug the brief describes. Robots stuck at walls had the same effect.
12. **Homing**: returning robots also turn toward the nest (path integration,
    i.e. odometry) and, when blocked, slide along the wall toward the nest's
    side for `robot.detourTicks` ticks. Without this the walled-corridor arena
    delivered 1 unit in 6,000 ticks; with it, 201.
13. **The nest emits home scent** every tick from its cells (`deposit.nestEmit`).
14. **Determinism**: both sides use Mulberry32 and a sine/cosine built only from
    +, −, ×, ÷ and floor (system `sin` differs in the last bit between V8 and
    libm, enough to make runs diverge). Rendering uses `Math.sin`; it never
    touches physics.
15. **Raw (uncompressed) frames** carry `model_version = 0`.


Choices added during the production upgrade are listed in `STATUS.md` and in
the `assumptions` block of `shared/sim_params.json`, where each value is marked
`assumption`, `derived` or `measured`.
