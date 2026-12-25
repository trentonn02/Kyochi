// The study screen's question box, shared by the main mode and world mode: beside the map, or floating over it
// ("dynamic", settings.studyFloat), and the small controls at its top.
import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useApp, useT } from '../app/context';
import { isTouch, useNarrow } from '../app/install';
import { SIDE_WIDTH_RANGE } from '../settings/settings';
import { play } from '../sound/sound';

/** the controls leave the focus where it is, so the number keys and the answer box go on working */
const keepFocus = (e: ReactMouseEvent) => e.preventDefault();

type Box = { x: number; y: number; w: number; h: number };
const MIN_W = 300, MIN_H = 220;

/**
 * Drag (by the card's top) and resize (by its corner) for the floating study card. The live box is local state
 * while dragging; it is saved to settings on release, so it is remembered. Double-clicking the top resets it.
 */
export function useFloatCard() {
  const { settings, setSettings } = useApp();
  // narrow screens always stack the map and the box
  const enabled = !useNarrow() && settings.studyFloat;
  const hostRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const [box, setBox] = useState<Box | null>(settings.floatBox);
  useEffect(() => setBox(settings.floatBox), [settings.floatBox]);
  const latest = useRef(settings);
  latest.current = settings;

  const clamp = useCallback((b: Box): Box => {
    const host = hostRef.current;
    if (!host) return b;
    const W = host.clientWidth, H = host.clientHeight;
    const w = Math.min(Math.max(MIN_W, b.w), W - 16), h = Math.min(Math.max(MIN_H, b.h), H - 16);
    return { w, h, x: Math.min(Math.max(8, b.x), W - w - 8), y: Math.min(Math.max(8, b.y), H - h - 8) };
  }, []);
  // keep the card on screen when the window shrinks
  useEffect(() => {
    if (!enabled) return;
    const on = () => setBox((b) => (b ? clamp(b) : b));
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [enabled, clamp]);

  const start = (mode: 'move' | 'resize') => (e: React.PointerEvent) => {
    if (!enabled || e.button !== 0) return;
    if (mode === 'move' && (e.target as HTMLElement).closest('button, a, input, textarea, select')) return;
    const host = hostRef.current, panel = panelRef.current;
    if (!host || !panel) return;
    e.preventDefault();
    const hr = host.getBoundingClientRect(), pr = panel.getBoundingClientRect();
    const from: Box = { x: pr.left - hr.left, y: pr.top - hr.top, w: pr.width, h: pr.height };
    const px = e.clientX, py = e.clientY;
    let cur = from;
    document.body.classList.add(mode === 'move' ? 'dragging-card' : 'resizing-card');
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - px, dy = ev.clientY - py;
      cur = clamp(mode === 'move' ? { ...from, x: from.x + dx, y: from.y + dy } : { ...from, w: from.w + dx, h: from.h + dy });
      setBox(cur);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('dragging-card', 'resizing-card');
      if (cur !== from) setSettings({ ...latest.current, floatBox: cur });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const reset = () => setSettings({ ...latest.current, floatBox: null });
  const style: React.CSSProperties | undefined = enabled && box ? { left: box.x, top: box.y, width: box.w, height: box.h, right: 'auto', maxHeight: 'none' } : undefined;
  return { hostRef, panelRef, floating: enabled, custom: enabled && !!box, style, onMove: start('move'), onResize: start('resize'), reset };
}
export type FloatCard = ReturnType<typeof useFloatCard>;

/** The floating box's handle, above its contents. */
export function FloatGrip({ card }: { card: FloatCard }) {
  const t = useT();
  if (!card.floating) return null;
  return (
    <div className="float-grip" onPointerDown={card.onMove} onDoubleClick={card.reset} title={t('floatGrip')}>
      <span />
    </div>
  );
}

/** The floating box's resize corner, below its contents. */
export function FloatResize({ card }: { card: FloatCard }) {
  const t = useT();
  if (!card.floating) return null;
  return (
    <div className="float-resize" onPointerDown={card.onResize} title={t('floatResize')} aria-label={t('floatResize')}>
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
        <path d="M3 11 L11 3 M7.5 3 H11 V6.5 M3 7.5 V11 H6.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

/** Switches the box between its place beside the map and floating over it (the same setting as in Settings). The icon
 *  shows the layout it switches to. Not on phones and tablets. */
export function BoxToggle() {
  const { settings, setSettings } = useApp();
  const t = useT();
  const narrow = useNarrow();
  if (narrow || isTouch()) return null;
  const label = t(settings.studyFloat ? 'boxDock' : 'boxFloat');
  const left = settings.studySide === 'left';
  return (
    <button className="box-toggle" title={label} aria-label={label} onMouseDown={keepFocus} onClick={() => (play('tap'), setSettings({ ...settings, studyFloat: !settings.studyFloat }))}>
      <svg width="16" height="14" viewBox="0 0 16 14" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
        <rect x="1" y="1" width="14" height="12" rx="1.5" />
        {settings.studyFloat ? <path d={left ? 'M6 1v12' : 'M10 1v12'} /> : <rect x={left ? 3.2 : 7.8} y="3.4" width="5" height="6" rx="1" fill="currentColor" stroke="none" />}
      </svg>
    </button>
  );
}

/** Subtle − / + buttons that scale the question panel (the same setting as Settings → panel width). */
export function UiScale() {
  const { settings, setSettings } = useApp();
  const t = useT();
  const STEP = 20;
  const [lo, hi] = SIDE_WIDTH_RANGE;
  const set = (d: number) => setSettings({ ...settings, sideWidth: Math.max(lo, Math.min(hi, settings.sideWidth + d)) });
  return (
    <div className="ui-scale" role="group" aria-label={`${t('uiSmaller')} / ${t('uiBigger')}`} onMouseDown={keepFocus}>
      <button onClick={() => set(-STEP)} disabled={settings.sideWidth <= lo} title={t('uiSmaller')} aria-label={t('uiSmaller')}>
        −
      </button>
      <button onClick={() => set(STEP)} disabled={settings.sideWidth >= hi} title={t('uiBigger')} aria-label={t('uiBigger')}>
        +
      </button>
    </div>
  );
}
