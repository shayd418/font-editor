/** WOFF 1.0 encode/decode (zlib-compressed sfnt tables). */
import { zlibSync, unzlibSync } from 'fflate';
import { BinaryWriter, readTag, viewOf } from './binary';
import { readSfnt, writeSfnt, tableChecksum } from './sfnt';

export const decodeWoff = (bytes: Uint8Array): Uint8Array => {
  const v = viewOf(bytes);
  const flavor = v.getUint32(4);
  const num = v.getUint16(12);
  const tables = new Map<string, Uint8Array>();
  for (let i = 0; i < num; i++) {
    const o = 44 + i * 20;
    const tag = readTag(v, o);
    const offset = v.getUint32(o + 4);
    const compLength = v.getUint32(o + 8);
    const origLength = v.getUint32(o + 12);
    const raw = bytes.subarray(offset, offset + compLength);
    tables.set(tag, compLength < origLength ? unzlibSync(raw) : raw.slice());
  }
  return writeSfnt(flavor, tables);
};

export const encodeWoff = (sfntBytes: Uint8Array): Uint8Array => {
  const { version, tables } = readSfnt(sfntBytes);
  const tags = [...tables.keys()].sort();
  const entries = tags.map((tag) => {
    const orig = tables.get(tag)!;
    const comp = zlibSync(orig, { level: 9 });
    const data = comp.length < orig.length ? comp : orig;
    return { tag, orig, data, checksum: tableChecksum(orig) };
  });
  const headerSize = 44 + entries.length * 20;
  let offset = headerSize;
  const offsets = entries.map((e) => {
    const o = offset;
    offset += (e.data.length + 3) & ~3;
    return o;
  });
  const totalSfntSize = 12 + 16 * entries.length + entries.reduce((n, e) => n + ((e.orig.length + 3) & ~3), 0);
  const w = new BinaryWriter(offset);
  w.tag('wOFF').u32(version).u32(offset).u16(entries.length).u16(0).u32(totalSfntSize);
  w.u16(1).u16(0).u32(0).u32(0).u32(0).u32(0).u32(0);
  entries.forEach((e, i) => w.tag(e.tag).u32(offsets[i]).u32(e.data.length).u32(e.orig.length).u32(e.checksum));
  for (const e of entries) w.bytes(e.data).padTo4();
  return w.toBytes();
};
