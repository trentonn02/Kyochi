// Minimal ESRI shapefile reader for the build scripts: polygon (5) / polyline (3) / point (1) .shp records and
// their .dbf attributes (text decoded with the given encoding — 国土数値情報's older files are Shift-JIS).
import fs from 'node:fs';

export function readShp(file) {
  const b = fs.readFileSync(file);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out = [];
  let o = 100;
  while (o + 8 <= b.length) {
    const len = v.getInt32(o + 4, false) * 2; // content length in 16-bit words, big-endian
    const c = o + 8;
    const type = v.getInt32(c, true);
    if (type === 0) out.push(null);
    else if (type === 1) out.push({ type: 'Point', coordinates: [v.getFloat64(c + 4, true), v.getFloat64(c + 12, true)] });
    else if (type === 3 || type === 5) {
      const nParts = v.getInt32(c + 36, true), nPts = v.getInt32(c + 40, true);
      const parts = [];
      for (let i = 0; i < nParts; i++) parts.push(v.getInt32(c + 44 + i * 4, true));
      const p0 = c + 44 + nParts * 4;
      const rings = parts.map((start, i) => {
        const end = i + 1 < nParts ? parts[i + 1] : nPts;
        const r = [];
        for (let k = start; k < end; k++) r.push([v.getFloat64(p0 + k * 16, true), v.getFloat64(p0 + k * 16 + 8, true)]);
        return r;
      });
      out.push({ type: type === 5 ? 'Polygon' : 'MultiLineString', coordinates: rings });
    } else throw new Error('unsupported shape type ' + type);
    o = c + len;
  }
  return out;
}

export function readDbf(file, encoding = 'shift_jis') {
  const b = fs.readFileSync(file);
  const n = b.readUInt32LE(4), headerLen = b.readUInt16LE(8), recLen = b.readUInt16LE(10);
  const dec = new TextDecoder(encoding);
  const fields = [];
  for (let o = 32; b[o] !== 0x0d; o += 32) {
    const name = b.subarray(o, o + 11).toString('latin1').replace(/\0.*$/, '');
    fields.push({ name, type: String.fromCharCode(b[o + 11]), len: b[o + 16] });
  }
  const rows = [];
  for (let i = 0; i < n; i++) {
    let o = headerLen + i * recLen + 1; // skip the deletion flag
    const row = {};
    for (const f of fields) {
      const s = dec.decode(b.subarray(o, o + f.len)).trim();
      row[f.name] = f.type === 'N' || f.type === 'F' ? (s === '' ? null : Number(s)) : s;
      o += f.len;
    }
    rows.push(row);
  }
  return { fields, rows };
}
