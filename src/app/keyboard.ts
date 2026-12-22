/**
 * Phones: while the on-screen keyboard is up, the browser only shrinks the *visual* viewport and scrolls the page
 * to show the focused box, pushing the whole screen (and the map) up out of sight. Instead, the app is pinned to
 * exactly the visible area above the keyboard (html.kb-open + --vv-top / --vv-h, see base.css), so nothing scrolls
 * away and the bottom of the study panel sits right on top of the keyboard.
 */
const TOUCH = '(hover: none) and (pointer: coarse)';
/** less than this between the window and the visible area is browser chrome, not a keyboard */
const MIN_KB = 80;

let installed = false;
let open = false;
const listeners = new Set<(open: boolean) => void>();

/** Is the on-screen keyboard up (phones)? */
export const keyboardOpen = () => open;
/** Called whenever the keyboard opens or closes. */
export function onKeyboard(f: (open: boolean) => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

export function installKeyboardViewport(): void {
  const vv = window.visualViewport;
  if (installed || !vv) return;
  installed = true;
  const root = document.documentElement;
  const touch = window.matchMedia(TOUCH);
  let raf = 0;
  const update = () => {
    raf = 0;
    // pinch-zoomed: the visual viewport is small because of the zoom, not a keyboard
    const kb = touch.matches && vv.scale < 1.05 && window.innerHeight - vv.height > MIN_KB;
    if (kb) {
      root.style.setProperty('--vv-top', `${Math.round(vv.offsetTop)}px`);
      root.style.setProperty('--vv-h', `${Math.round(vv.height)}px`);
    }
    root.classList.toggle('kb-open', kb);
    if (kb !== open) {
      open = kb;
      // the browser may have scrolled the page to reveal the box: the pinned app needs no scrolling
      if (!kb) window.scrollTo(0, 0);
      listeners.forEach((f) => f(kb));
    }
  };
  const schedule = () => {
    if (!raf) raf = requestAnimationFrame(update);
  };
  vv.addEventListener('resize', schedule);
  vv.addEventListener('scroll', schedule);
  window.addEventListener('orientationchange', schedule);
  update();
}
