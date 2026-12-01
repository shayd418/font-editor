/** Rewrite the family name in a 'name' table so an edited font installs beside the original. */
import { BinaryWriter, viewOf } from './binary';

interface NameRecord {
  platformID: number;
  encodingID: number;
  languageID: number;
  nameID: number;
  bytes: Uint8Array;
}

const isUtf16 = (r: NameRecord) => r.platformID === 0 || r.platformID === 3;

const encode = (r: NameRecord, s: string): Uint8Array => {
  if (isUtf16(r)) {
    const w = new BinaryWriter(s.length * 2);
    for (let i = 0; i < s.length; i++) w.u16(s.charCodeAt(i));
    return w.toBytes();
  }
  return Uint8Array.from(s, (ch) => (ch.charCodeAt(0) < 128 ? ch.charCodeAt(0) : 63));
};

const decode = (r: NameRecord): string => {
  if (!isUtf16(r)) return String.fromCharCode(...r.bytes);
  const v = viewOf(r.bytes);
  let s = '';
  for (let i = 0; i + 1 < r.bytes.length; i += 2) s += String.fromCharCode(v.getUint16(i));
  return s;
};

export const readNameRecords = (table: Uint8Array): NameRecord[] => {
  const v = viewOf(table);
  const count = v.getUint16(2);
  const storage = v.getUint16(4);
  const out: NameRecord[] = [];
  for (let i = 0; i < count; i++) {
    const o = 6 + i * 12;
    const len = v.getUint16(o + 8), off = v.getUint16(o + 10);
    out.push({
      platformID: v.getUint16(o),
      encodingID: v.getUint16(o + 2),
      languageID: v.getUint16(o + 4),
      nameID: v.getUint16(o + 6),
      bytes: table.slice(storage + off, storage + off + len),
    });
  }
  return out;
};

export const getName = (table: Uint8Array, nameID: number): string | undefined => {
  const recs = readNameRecords(table).filter((r) => r.nameID === nameID);
  const best = recs.find((r) => r.platformID === 3 && (r.languageID & 0x3ff) === 9) ?? recs[0];
  return best && decode(best);
};

export const postScriptSafe = (s: string): string => s.replace(/[^\x21-\x7e]|[\[\](){}<>/%]/g, '').slice(0, 63) || 'EditedFont';

export const renameFamily = (table: Uint8Array, family: string, style: string): Uint8Array => {
  const ps = `${postScriptSafe(family)}-${postScriptSafe(style)}`;
  const values: Record<number, string> = {
    1: family,
    3: `${ps};edited`,
    4: `${family} ${style}`,
    6: ps,
    16: family,
    21: family,
  };
  const records = readNameRecords(table)
    .filter((r) => r.languageID < 0x8000)
    .map((r) => (values[r.nameID] !== undefined ? { ...r, bytes: encode(r, values[r.nameID]) } : r))
    .sort((a, b) => a.platformID - b.platformID || a.encodingID - b.encodingID || a.languageID - b.languageID || a.nameID - b.nameID);

  const w = new BinaryWriter(table.length + 256);
  w.u16(0).u16(records.length).u16(6 + records.length * 12);
  const storage = new BinaryWriter(table.length);
  for (const r of records) {
    w.u16(r.platformID).u16(r.encodingID).u16(r.languageID).u16(r.nameID).u16(r.bytes.length).u16(storage.length);
    storage.bytes(r.bytes);
  }
  return w.bytes(storage.toBytes()).toBytes();
};
