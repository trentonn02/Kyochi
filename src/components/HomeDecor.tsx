// Decoration of the main-menu themes with fixed colors (night, topographic).
// All of it is decoration only (aria-hidden, no pointer events) and follows the animation setting via CSS.

/** deterministic pseudo-random numbers, so the decoration is the same on every visit */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Decoration of the fixed-color themes. `back` layers sit behind the map (seen where the paper table shows), the
 *  others above it along the edges. Pure decoration: aria-hidden, no pointer events. */
export function ThemeDecor({ theme }: { theme: string }) {
  if (theme === 'night')
    return (
      <div className="theme-decor over" aria-hidden>
        <div className="nt-stars" style={{ backgroundImage: STARS }} />
        <div className="nt-moon" />
        <div className="nt-vignette" />
      </div>
    );
  if (theme === 'candy')
    return (
      <div className="theme-decor over" aria-hidden>
        <div className="cd-sprinkles" style={{ backgroundImage: SPRINKLES }} />
        <div className="cd-candy cd-lolly" />
        <div className="cd-candy cd-wrap" />
      </div>
    );
  if (theme === 'topo')
    return (
      <div className="theme-decor back" aria-hidden>
        <div className="tp-sea" />
        <div className="tp-grid" />
        <div className="tp-frame">
          <span className="tp-tl">N 46°</span>
          <span className="tp-tr">E 146°</span>
          <span className="tp-bl">E 128°</span>
          <span className="tp-br">N 30°</span>
        </div>
      </div>
    );
  return null;
}

/** night sky: a sparse tile of tiny stars (shown only in a band at the top) */
const STARS = (() => {
  const r = rng(11);
  let s = '';
  for (let i = 0; i < 40; i++) s += `<circle cx='${(r() * 400).toFixed(1)}' cy='${(r() * 300).toFixed(1)}' r='${(0.4 + r() * 0.9).toFixed(2)}' fill='%23e8eeff' opacity='${(0.3 + r() * 0.6).toFixed(2)}'/>`;
  return `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='400' height='300'>${s}</svg>")`;
})();

/** candy: a tile of rainbow sprinkles (little rounded bars at random angles) */
const SPRINKLES = (() => {
  const r = rng(7);
  const cols = ['%23ff6fa8', '%23ffd23f', '%2357d6c3', '%238f7bff', '%23ff9f43', '%2385e06a', '%23ffffff'];
  let s = '';
  for (let i = 0; i < 46; i++) {
    const x = (r() * 400).toFixed(1), y = (r() * 300).toFixed(1), a = Math.round(r() * 180);
    s += `<rect x='${x}' y='${y}' width='9' height='3' rx='1.5' fill='${cols[Math.floor(r() * cols.length)]}' transform='rotate(${a} ${x} ${y})' opacity='0.9'/>`;
  }
  return `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='400' height='300'>${s}</svg>")`;
})();
