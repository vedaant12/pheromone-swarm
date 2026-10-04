"""Communication for one tick (mirrors ``src/sim/baseline.ts``).

Every robot whose send slot falls on this tick serialises its real local
patch into a real frame and broadcasts it to the robots within
``comms_radius``. Bandwidth is the measured length of those frames.

Radio capacity (when ``bitrate_kbps`` is set): robots near each other share one
channel. Per tick a neighbourhood carries ``C = bitrate x channelEfficiency x
tickSeconds`` bits. The load seen by receiver r is every bit sent this tick by r
and its neighbours; if it exceeds C, each copy addressed to r survives with
probability ``C / load``, drawn from a dedicated channel RNG.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Protocol

import numpy as np
import numpy.typing as npt

from .messages import OVERHEAD_BYTES, MessageHeader, MsgType, crc16, encode_message
from .params import SimConfig
from .patches import PatchExtractor, encode_payload, payload_bytes, payload_food_mean
from .rng import Mulberry32


def sends_this_tick(tick: int, robot_id: int, msg_hz: float, tick_hz: float) -> bool:
    """Whether a robot may transmit on ``tick`` at ``msg_hz`` sends per second.

    Robots are phase-staggered by id so channel load spreads across ticks.
    """
    if msg_hz <= 0:
        return False
    if msg_hz >= tick_hz:
        return True
    t = tick + robot_id
    return math.floor(((t + 1) * msg_hz) / tick_hz) > math.floor((t * msg_hz) / tick_hz)


def channel_capacity_bits(cfg: SimConfig) -> float:
    """Channel capacity in bits per tick (``inf`` for an ideal channel)."""
    if cfg.bitrate_kbps is None:
        return math.inf
    return cfg.bitrate_kbps * 1000 * cfg.units.channel_efficiency * cfg.units.tick_seconds


class CommsSender(Protocol):
    id: int
    x: float
    y: float
    seq: int


@dataclass
class CommsTick:
    msgs: int = 0
    """Messages put on the air this tick."""
    tx_bytes: int = 0
    """Bytes transmitted, counting each broadcast once."""
    rx_bytes: int = 0
    """Bytes delivered, one copy per neighbour that received it. Primary metric."""
    dropped_bytes: int = 0
    """Copies lost because the shared channel was over capacity."""
    fp32_rx_bytes: int = 0
    """What rx_bytes would be if the same deliveries carried float32 payloads."""
    edges: list[tuple[int, int]] = field(default_factory=list)
    """Delivered (sender, receiver) pairs."""
    digest: int = 0xFFFF
    """CRC-16 chained over every message sent this tick, in sender order."""
    messages: list[bytes] = field(default_factory=list)
    recruit_mean: list[float] = field(default_factory=list)
    """Strongest food report each robot received (by index); -1 when none."""
    recruit_x: list[float] = field(default_factory=list)
    recruit_y: list[float] = field(default_factory=list)


def comms_tick(
    cfg: SimConfig,
    extractor: PatchExtractor,
    robots: Sequence[CommsSender],
    neighbours: Sequence[Sequence[int]],
    tick: int,
    channel_rng: Mulberry32,
    keep_messages: bool = False,
) -> CommsTick:
    c = cfg.comms
    norm = cfg.fields.norm_scale
    n = len(robots)
    out = CommsTick(recruit_mean=[-1.0] * n, recruit_x=[0.0] * n, recruit_y=[0.0] * n)
    fp32_len = OVERHEAD_BYTES + payload_bytes(c.patch_size, 32)

    # 1. Build every frame for this tick.
    senders: list[int] = []
    frames: list[bytes] = []
    means: list[float] = []
    refreshed = False
    for i, r in enumerate(robots):
        if not sends_this_tick(tick, r.id, c.msg_hz, cfg.units.tick_hz):
            continue
        if not refreshed:
            extractor.refresh()
            refreshed = True
        patch = extractor.extract(r.x, r.y)
        payload = encode_payload(patch, norm, c.quant_bits)
        msg = encode_message(
            MessageHeader(r.id, r.seq, tick, MsgType.RAW, c.quant_bits, c.model_version), payload
        )
        r.seq = (r.seq + 1) & 0xFFFFFFFF
        senders.append(i)
        frames.append(msg)
        means.append(payload_food_mean(payload, c.patch_size, norm, c.quant_bits))
        out.msgs += 1
        out.tx_bytes += len(msg)
        out.digest = crc16(msg, out.digest)
        if keep_messages:
            out.messages.append(msg)

    # 2. Load on each robot's local channel: its own frame plus its neighbours'.
    capacity = channel_capacity_bits(cfg)
    load: npt.NDArray[np.float64] = np.zeros(n, dtype=np.float64)
    if capacity != math.inf:
        for k, s in enumerate(senders):
            bits = len(frames[k]) * 8
            load[s] += bits
            for j in neighbours[s]:
                load[j] += bits

    # 3. Deliver, sender by sender, receiver by receiver (ascending ids).
    for k, s in enumerate(senders):
        length = len(frames[k])
        m = means[k]
        sx = robots[s].x
        sy = robots[s].y
        for rcv in neighbours[s]:
            demand = float(load[rcv])
            ok = demand <= capacity or channel_rng.next() < capacity / demand
            if not ok:
                out.dropped_bytes += length
                continue
            out.rx_bytes += length
            out.fp32_rx_bytes += fp32_len
            out.edges.append((robots[s].id, robots[rcv].id))
            if m > out.recruit_mean[rcv]:
                out.recruit_mean[rcv] = m
                out.recruit_x[rcv] = sx
                out.recruit_y[rcv] = sy
    return out
