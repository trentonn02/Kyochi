// Download 国土地理院 標高タイル (dem_png, DEM10B-based) at zoom 8 covering all of Japan's territory.
// https://maps.gsi.go.jp/development/demtile.html — attribution: 国土地理院
// Tiles that are entirely sea return 404 and are skipped.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const Z = 8;
const DIR = path.join(ROOT, 'data/raw/dem', String(Z));
fs.mkdirSync(DIR, { recursive: true });
const BBOX = [122.5, 20.2, 154.2, 45.8];

const lon2x = (lon) => Math.floor(((lon + 180) / 360) * 2 ** Z);
const lat2y = (lat) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** Z);
};
const jobs = [];
for (let x = lon2x(BBOX[0]); x <= lon2x(BBOX[2]); x++)
  for (let y = lat2y(BBOX[3]); y <= lat2y(BBOX[1]); y++) jobs.push([x, y]);
console.log('candidate tiles', jobs.length);

let ok = 0, missing = 0;
const missFile = path.join(DIR, 'missing.json');
const knownMissing = new Set(fs.existsSync(missFile) ? JSON.parse(fs.readFileSync(missFile, 'utf8')) : []);
async function worker() {
  while (jobs.length) {
    const [x, y] = jobs.shift();
    const f = path.join(DIR, `${x}_${y}.png`);
    if (fs.existsSync(f)) { ok++; continue; }
    if (knownMissing.has(`${x}_${y}`)) { missing++; continue; }
    const url = `https://cyberjapandata.gsi.go.jp/xyz/dem_png/${Z}/${x}/${y}.png`;
    for (let t = 0; t < 4; t++) {
      try {
        const res = await fetch(url, { headers: { 'User-Agent': 'KyouchiGeographyBuild/1.0' } });
        if (res.status === 404) { missing++; knownMissing.add(`${x}_${y}`); break; }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
        ok++;
        break;
      } catch (e) {
        await new Promise((r) => setTimeout(r, 2000 * (t + 1)));
      }
    }
    await new Promise((r) => setTimeout(r, 120));
  }
}
await Promise.all([worker(), worker(), worker()]);
fs.writeFileSync(missFile, JSON.stringify([...knownMissing]));
console.log('tiles ok', ok, 'sea/missing', missing);
