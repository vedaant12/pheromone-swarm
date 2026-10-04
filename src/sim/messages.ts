/**
 * Binary wire format shared by every communication mode.
 *
 *   offset size field          type   notes
 *   0      2    robot_id       u16 LE
 *   2      4    seq            u32 LE per-sender counter, wraps at 2^32
 *   6      4    tick           u32 LE sim tick at send time
 *   10     1    flags          u8     bits 0-1 message type; bit 2 float32 payload;
 *                                        bits 4-7 quantBits-1 (ignored when bit 2 is set)
 *   11     2    model_version  u16 LE 0 for raw (uncompressed) payloads
 *   13     n    payload               bit-packed codes, MSB first, or float32 LE values
 *   13+n   2    crc16          u16 LE CRC-16/CCITT-FALSE over bytes [0, 13+n)
 *
 * Total size = 15 + n bytes. Mirrors `python/sim/messages.py`; the parity test
 * checks the two produce byte-identical messages.
 */

export const HEADER_BYTES = 13;
const CRC_BYTES = 2;
export const OVERHEAD_BYTES = HEADER_BYTES + CRC_BYTES;

export const MsgType = {
  RAW: 0,
  FULL: 1,
  DELTA: 2,
} as const;
export type MsgType = (typeof MsgType)[keyof typeof MsgType];

/** quantBits value meaning "raw float32 payload, no quantisation". */
export const FLOAT32_BITS = 32;
const FLAG_FLOAT = 0x04;

export interface MessageHeader {
  robotId: number;
  seq: number;
  tick: number;
  type: MsgType;
  /** 1-16 for quantised codes, 32 for float32 values. */
  quantBits: number;
  modelVersion: number;
}

/** CRC-16/CCITT-FALSE: poly 0x1021, init 0xFFFF, no reflection, no final xor. */
export function crc16(data: Uint8Array, init = 0xffff, start = 0, end = data.length): number {
  let crc = init;
  for (let i = start; i < end; i++) {
    crc ^= data[i]! << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

export function encodeMessage(h: MessageHeader, payload: Uint8Array): Uint8Array {
  const buf = new Uint8Array(HEADER_BYTES + payload.length + CRC_BYTES);
  const dv = new DataView(buf.buffer);
  dv.setUint16(0, h.robotId & 0xffff, true);
  dv.setUint32(2, h.seq >>> 0, true);
  dv.setUint32(6, h.tick >>> 0, true);
  const flags = h.quantBits === FLOAT32_BITS ? (h.type & 0x03) | FLAG_FLOAT : (h.type & 0x03) | (((h.quantBits - 1) & 0x0f) << 4);
  dv.setUint8(10, flags);
  dv.setUint16(11, h.modelVersion & 0xffff, true);
  buf.set(payload, HEADER_BYTES);
  const crc = crc16(buf, 0xffff, 0, HEADER_BYTES + payload.length);
  dv.setUint16(HEADER_BYTES + payload.length, crc, true);
  return buf;
}

export interface DecodedMessage extends MessageHeader {
  payload: Uint8Array;
  crcOk: boolean;
}

export function decodeMessage(buf: Uint8Array): DecodedMessage {
  if (buf.length < OVERHEAD_BYTES) throw new Error(`message too short: ${buf.length} bytes`);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const flags = dv.getUint8(10);
  const n = buf.length - OVERHEAD_BYTES;
  const crc = dv.getUint16(HEADER_BYTES + n, true);
  return {
    robotId: dv.getUint16(0, true),
    seq: dv.getUint32(2, true),
    tick: dv.getUint32(6, true),
    type: (flags & 0x03) as MsgType,
    quantBits: flags & FLAG_FLOAT ? FLOAT32_BITS : ((flags >> 4) & 0x0f) + 1,
    modelVersion: dv.getUint16(11, true),
    payload: buf.slice(HEADER_BYTES, HEADER_BYTES + n),
    crcOk: crc16(buf, 0xffff, 0, HEADER_BYTES + n) === crc,
  };
}
