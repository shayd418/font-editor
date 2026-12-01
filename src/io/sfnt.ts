/** sfnt container (TTF / OTF) reading and writing. */
import { BinaryWriter, readTag, viewOf } from './binary';

export type TableMap = Map<string, Uint8Array>;

export const SFNT_TRUETYPE = 0x00010000;
export const SFNT_CFF = 0x4f54544f; // 'OTTO'

export interface Sfnt {
  readonly version: number;
  readonly tables: TableMap;
}

export const readSfnt = (bytes: Uint8Array): Sfnt => {
  const v = viewOf(bytes);
  const version = v.getUint32(0);
  const num = v.getUint16(4);
  const tables: TableMap = new Map();
  for (let i = 0; i < num; i++) {
    const o = 12 + i * 16;
    const tag = readTag(v, o);
    const offset = v.getUint32(o + 8);
    const length = v.getUint32(o + 12);
    tables.set(tag, bytes.slice(offset, offset + length));
  }
  return { version, tables };
};

export const tableChecksum = (b: Uint8Array): number => {
  const padded = new Uint8Array((b.length + 3) & ~3);
  padded.set(b);
  const v = viewOf(padded);
  let sum = 0;
  for (let i = 0; i < padded.length; i += 4) sum = (sum + v.getUint32(i)) >>> 0;
  return sum;
};

/** Serialize tables into an sfnt, with checksums and head.checkSumAdjustment. */
export const writeSfnt = (version: number, tables: TableMap): Uint8Array => {
  const tags = [...tables.keys()].sort();
  const num = tags.length;
  let pow = 1, log = 0;
  while (pow * 2 <= num) {
    pow *= 2;
    log++;
  }
  const head = tables.get('head');
  if (head) new DataView(head.buffer, head.byteOffset, head.byteLength).setUint32(8, 0);

  const w = new BinaryWriter(1 << 16);
  w.u32(version).u16(num).u16(pow * 16).u16(log).u16(num * 16 - pow * 16);
  let offset = 12 + num * 16;
  const offsets: number[] = [];
  for (const tag of tags) {
    const t = tables.get(tag)!;
    offsets.push(offset);
    w.tag(tag).u32(tableChecksum(t)).u32(offset).u32(t.length);
    offset += (t.length + 3) & ~3;
  }
  for (const tag of tags) w.bytes(tables.get(tag)!).padTo4();
  const out = w.toBytes();
  if (head) {
    const headOffset = offsets[tags.indexOf('head')];
    const adj = (0xb1b0afba - tableChecksum(out)) >>> 0;
    new DataView(out.buffer).setUint32(headOffset + 8, adj);
    new DataView(head.buffer, head.byteOffset, head.byteLength).setUint32(8, adj);
  }
  return out;
};
