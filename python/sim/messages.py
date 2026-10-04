"""Binary wire format shared by every communication mode (mirrors ``src/sim/messages.ts``).

::

    offset size field          type   notes
    0      2    robot_id       u16 LE
    2      4    seq            u32 LE per-sender counter, wraps at 2^32
    6      4    tick           u32 LE sim tick at send time
    10     1    flags          u8     bits 0-1 message type; bit 2 float32 payload;
                                       bits 4-7 quantBits-1 (ignored when bit 2 is set)
    11     2    model_version  u16 LE 0 for raw (uncompressed) payloads
    13     n    payload               bit-packed codes, MSB first, or float32 LE values
    13+n   2    crc16          u16 LE CRC-16/CCITT-FALSE over bytes [0, 13+n)

Total size = 15 + n bytes.
"""

from __future__ import annotations

import binascii
import struct
from dataclasses import dataclass
from enum import IntEnum

HEADER_BYTES = 13
CRC_BYTES = 2
OVERHEAD_BYTES = HEADER_BYTES + CRC_BYTES

FLOAT32_BITS = 32
"""quant_bits value meaning "raw float32 payload, no quantisation"."""
_FLAG_FLOAT = 0x04

_HEADER = struct.Struct("<HIIBH")
assert _HEADER.size == HEADER_BYTES


class MsgType(IntEnum):
    RAW = 0
    FULL = 1
    DELTA = 2


def crc16(data: bytes, init: int = 0xFFFF) -> int:
    """CRC-16/CCITT-FALSE: poly 0x1021, init 0xFFFF, no reflection, no final xor.

    ``binascii.crc_hqx`` implements exactly this polynomial and bit order.
    """
    return binascii.crc_hqx(data, init)


@dataclass(frozen=True)
class MessageHeader:
    robot_id: int
    seq: int
    tick: int
    type: MsgType
    quant_bits: int
    model_version: int


def encode_message(h: MessageHeader, payload: bytes) -> bytes:
    if h.quant_bits == FLOAT32_BITS:
        flags = (int(h.type) & 0x03) | _FLAG_FLOAT
    else:
        flags = (int(h.type) & 0x03) | (((h.quant_bits - 1) & 0x0F) << 4)
    head = _HEADER.pack(
        h.robot_id & 0xFFFF, h.seq & 0xFFFFFFFF, h.tick & 0xFFFFFFFF, flags, h.model_version & 0xFFFF
    )
    body = head + payload
    return body + struct.pack("<H", crc16(body))


@dataclass(frozen=True)
class DecodedMessage:
    header: MessageHeader
    payload: bytes
    crc_ok: bool


def decode_message(buf: bytes) -> DecodedMessage:
    if len(buf) < OVERHEAD_BYTES:
        raise ValueError(f"message too short: {len(buf)} bytes")
    robot_id, seq, tick, flags, model_version = _HEADER.unpack_from(buf, 0)
    n = len(buf) - OVERHEAD_BYTES
    (crc,) = struct.unpack_from("<H", buf, HEADER_BYTES + n)
    header = MessageHeader(
        robot_id=robot_id,
        seq=seq,
        tick=tick,
        type=MsgType(flags & 0x03),
        quant_bits=FLOAT32_BITS if flags & _FLAG_FLOAT else ((flags >> 4) & 0x0F) + 1,
        model_version=model_version,
    )
    payload = bytes(buf[HEADER_BYTES : HEADER_BYTES + n])
    return DecodedMessage(header=header, payload=payload, crc_ok=crc16(bytes(buf[: HEADER_BYTES + n])) == crc)
