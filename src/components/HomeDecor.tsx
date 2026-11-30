// Old Japanese map (古地図) decoration for the main menu:
//   - behind the map: washi paper grain, gold-leaf flecks (金砂子) and a faint 青海波 wave pattern in the "sea"
//     (the paper-mode map canvas is transparent around the islands, so this shows only where there is no land)
//   - above the map: a few slowly drifting golden cloud bands (金雲 / すやり霞) along the edges
//   - next to the title: a vermilion seal (落款)
// All of it is decoration only (aria-hidden, no pointer events) and follows the animation setting via CSS.

/** deterministic pseudo-random numbers, so the flecks are the same on every visit */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** gold flecks: a 480px tile of small irregular gold specks */
const FLECKS = (() => {
  const r = rng(7);
  let s = '';
  for (let i = 0; i < 34; i++) {
    const x = (r() * 480).toFixed(1), y = (r() * 480).toFixed(1);
    const w = (0.8 + r() * 2.6).toFixed(1), h = (0.6 + r() * 1.6).toFixed(1);
    const a = Math.round(r() * 180);
    const o = (0.35 + r() * 0.5).toFixed(2);
    s += `<rect x='${x}' y='${y}' width='${w}' height='${h}' transform='rotate(${a} ${x} ${y})' fill='%23c9a24a' opacity='${o}'/>`;
  }
  return `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='480' height='480'>${s}</svg>")`;
})();

/** washi fibers: fractal noise stretched sideways */
const FIBERS = `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='1600' height='1000' preserveAspectRatio='none'><filter id='f' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='0.006 0.06' numOctaves='3' seed='4' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.45  0 0 0 0 0.38  0 0 0 0 0.26  0 0 0 0.9 -0.32'/></filter><rect width='100%' height='100%' filter='url(%23f)'/></svg>")`;

export function HomeDecorBack() {
  return (
    <div className="home-decor" aria-hidden>
      <div className="decor-waves" />
      <div className="decor-paper" style={{ backgroundImage: `${FLECKS}, ${FIBERS}` }} />
    </div>
  );
}

/** One golden cloud: two or three overlapping horizontal bands with rounded, scalloped ends (すやり霞). */
function KinCloud({ bands, className }: { bands: [number, number, number][]; className: string }) {
  // each band: [x offset, y offset, length] in a 640 × 180 box
  const dots = (() => {
    const r = rng(className.length * 97 + bands.length);
    return bands.flatMap(([x, y, len]) =>
      Array.from({ length: Math.round(len / 22) }, () => [x + 10 + r() * (len - 20), y + 8 + r() * 34, 0.8 + r() * 1.6] as const)
    );
  })();
  return (
    <svg className={`kin-cloud ${className}`} viewBox="0 0 640 180" preserveAspectRatio="xMidYMid meet">
      <defs>
        {/* flat gold leaf with a soft sideways shimmer (no top-to-bottom shading: that made the bands look round) */}
        <linearGradient id={`kin-${className}`} x1="0" y1="0" x2="1" y2="0.2">
          <stop offset="0" stopColor="#e9cd83" />
          <stop offset="0.35" stopColor="#f5e4ab" />
          <stop offset="0.7" stopColor="#e6c676" />
          <stop offset="1" stopColor="#f1dc9c" />
        </linearGradient>
      </defs>
      {bands.map(([x, y, len], i) => {
        const h = 50, e = x + len;
        // long flat band; each end splits into rounded tongues with a notch between them, like painted すやり霞
        // the tongues stay within the band's height and reach outward (right: a short upper and a longer lower one;
        // left: the other way round)
        const d = `M${x},${y} L${e - 10},${y}
          C${e + 12},${y} ${e + 22},${y + 8} ${e + 14},${y + 19}
          C${e + 10},${y + 23} ${e + 6},${y + 24} ${e + 10},${y + 27}
          C${e + 34},${y + 28} ${e + 44},${y + h} ${e + 16},${y + h}
          L${x + 10},${y + h}
          C${x - 10},${y + h} ${x - 18},${y + 40} ${x - 8},${y + 33}
          C${x - 4},${y + 30} ${x - 4},${y + 28} ${x - 10},${y + 26}
          C${x - 36},${y + 24} ${x - 30},${y} ${x},${y} Z`;
        return (
          <g key={i}>
            <path d={d} fill={`url(#kin-${className})`} stroke="#ad8636" strokeWidth="1.5" strokeLinejoin="round" />
            {/* thin highlight lines along the band, as on painted screens */}
            <path d={`M${x + 30},${y + 11} L${e - 34},${y + 11}`} stroke="#fdf3d4" strokeWidth="1.6" strokeLinecap="round" opacity="0.75" />
            <path d={`M${x + 60},${y + h - 12} L${e - 70},${y + h - 12}`} stroke="#b8913e" strokeWidth="0.9" strokeLinecap="round" opacity="0.45" />
          </g>
        );
      })}
      {/* gold-leaf specks on the clouds */}
      {dots.map(([cx, cy, rr], i) => (
        <circle key={i} cx={cx} cy={cy} r={rr} fill="#a9822f" opacity="0.35" />
      ))}
    </svg>
  );
}

export function HomeDecorClouds() {
  return (
    <div className="home-clouds" aria-hidden>
      <KinCloud className="kc-1" bands={[[70, 30, 300], [200, 72, 360]]} />
      <KinCloud className="kc-2" bands={[[60, 20, 380], [180, 62, 300], [40, 104, 240]]} />
      <KinCloud className="kc-3" bands={[[120, 40, 400], [40, 84, 280]]} />
    </div>
  );
}

/** 落款: a small vermilion seal with 郷知 in white (白文印), slightly rough and tilted */
export function HomeSeal() {
  return (
    <svg className="home-seal" viewBox="0 0 64 64" aria-hidden>
      <defs>
        <filter id="seal-rough">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" />
        </filter>
      </defs>
      <g filter="url(#seal-rough)">
        <rect x="3" y="3" width="58" height="58" rx="4" fill="#c0392b" />
        <rect x="7" y="7" width="50" height="50" rx="2" fill="none" stroke="#f7e9e2" strokeWidth="1.4" opacity="0.85" />
        {/* read top-to-bottom, right column first: 郷 then 知 */}
        <text x="32" y="29" textAnchor="middle" fontSize="21" fill="#f7e9e2" style={{ fontFamily: 'var(--serif-ja), serif' }}>郷</text>
        <text x="32" y="52" textAnchor="middle" fontSize="21" fill="#f7e9e2" style={{ fontFamily: 'var(--serif-ja), serif' }}>知</text>
      </g>
    </svg>
  );
}
