// Resample GSI elevation tiles (Web Mercator, z8) into a raster in the national projection
// (see scripts/lib/projection.mjs) used by the 3D relief map.
//
// Output: public/data/terrain/height.png (RGB8, lossless)
//   value = R*256 + G ; elevation_m = value / 4 - 500 ; B = 255 where the DEM has data, 0 otherwise
// and public/data/terrain/terrain.json with the raster georeference.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { nationalProjection } from './lib/projection.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const Z = 8;
const TILE_DIR = path.join(ROOT, 'data/raw/dem', String(Z));
const OUT = path.join(ROOT, 'public/data/terrain');
fs.mkdirSync(OUT, { recursive: true });
const RES = 1.0; // km per pixel

const proj = nationalProjection();
// projected extent of the territory box
let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
for (let lon = 122.6; lon <= 154.2; lon += 0.1)
  for (const lat of [20.2, 45.8]) {
    const [x, y] = proj([lon, lat]);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
for (let lat = 20.2; lat <= 45.8; lat += 0.1)
  for (const lon of [122.6, 154.2]) {
    const [x, y] = proj([lon, lat]);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
x0 = Math.floor(x0); y0 = Math.floor(y0); x1 = Math.ceil(x1); y1 = Math.ceil(y1);
const W = Math.ceil((x1 - x0) / RES), H = Math.ceil((y1 - y0) / RES);
console.log('raster', W, 'x', H, 'extent', x0, y0, x1, y1);

// tile cache
const tiles = new Map();
function tile(tx, ty) {
  const k = tx + '_' + ty;
  if (tiles.has(k)) return tiles.get(k);
  const f = path.join(TILE_DIR, k + '.png');
  let t = null;
  if (fs.existsSync(f)) {
    const png = PNG.sync.read(fs.readFileSync(f));
    t = new Float32Array(256 * 256);
    for (let i = 0; i < 256 * 256; i++) {
      const r = png.data[i * 4], g = png.data[i * 4 + 1], b = png.data[i * 4 + 2];
      const v = r * 65536 + g * 256 + b;
      t[i] = v === 8388608 ? NaN : v < 8388608 ? v * 0.01 : (v - 16777216) * 0.01;
    }
  }
  tiles.set(k, t);
  return t;
}
function px(gx, gy) {
  const tx = Math.floor(gx / 256), ty = Math.floor(gy / 256);
  const t = tile(tx, ty);
  if (!t) return NaN;
  return t[(gy - ty * 256) * 256 + (gx - tx * 256)];
}
function sample(lon, lat) {
  const n = 2 ** Z * 256;
  const fx = ((lon + 180) / 360) * n - 0.5;
  const r = (lat * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n - 0.5;
  const ix = Math.floor(fx), iy = Math.floor(fy);
  const dx = fx - ix, dy = fy - iy;
  let s = 0, w = 0;
  for (const [ox, oy, ww] of [[0, 0, (1 - dx) * (1 - dy)], [1, 0, dx * (1 - dy)], [0, 1, (1 - dx) * dy], [1, 1, dx * dy]]) {
    const v = px(ix + ox, iy + oy);
    if (!Number.isNaN(v)) { s += v * ww; w += ww; }
  }
  return w > 0.2 ? s / w : NaN;
}

const png = new PNG({ width: W, height: H, colorType: 2 });
let land = 0, maxH = -Infinity;
for (let j = 0; j < H; j++) {
  for (let i = 0; i < W; i++) {
    const ll = proj.invert([x0 + (i + 0.5) * RES, y0 + (j + 0.5) * RES]);
    const h = ll ? sample(ll[0], ll[1]) : NaN;
    const o = (j * W + i) * 4;
    const has = !Number.isNaN(h);
    const v = Math.max(0, Math.min(65535, Math.round(((has ? h : 0) + 500) * 4)));
    png.data[o] = v >> 8; png.data[o + 1] = v & 255; png.data[o + 2] = has ? 255 : 0; png.data[o + 3] = 255;
    if (has) { land++; if (h > maxH) maxH = h; }
  }
}
fs.writeFileSync(path.join(OUT, 'height.png'), PNG.sync.write(png, { colorType: 2 }));
fs.writeFileSync(
  path.join(OUT, 'terrain.json'),
  JSON.stringify({ x0, y0, x1: x0 + W * RES, y1: y0 + H * RES, width: W, height: H, res: RES, encoding: 'elev_m = (R*256+G)/4 - 500; B=255 where DEM has data', source: '国土地理院 標高タイル (dem_png, z8)', maxElevation: maxH })
);
console.log('land px', land, 'max elevation', maxH.toFixed(1));
