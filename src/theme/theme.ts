// Theme system. A theme is a small set of base colours; every CSS token the app uses is derived from them, so a
// preset or a single custom colour restyles menus, panels, buttons, maps and the 3D view consistently.

export interface ThemeColors {
  background: string; // page background (washi)
  surface: string; // panels, cards
  text: string; // primary ink
  primary: string; // buttons, active navigation, selection
  accent: string; // hover highlights, hints, rules
  secondary: string; // success / progress
  error: string; // incorrect answers
  sea: string; // water on maps
}

export interface ThemePreset {
  id: string;
  ja: string;
  en: string;
  colors: ThemeColors;
  dark?: boolean;
}

export const PRESETS: ThemePreset[] = [
  {
    id: 'washi',
    ja: '和紙（標準）',
    en: 'Washi (default)',
    colors: { background: '#f6f2e9', surface: '#fbf9f4', text: '#2a2823', primary: '#2f4560', accent: '#b08a45', secondary: '#6f8a55', error: '#b0553d', sea: '#e8ecea' },
  },
  {
    id: 'ai',
    ja: '藍染',
    en: 'Indigo',
    colors: { background: '#eef1f5', surface: '#f8fafc', text: '#1c2533', primary: '#22437a', accent: '#b5843a', secondary: '#4c7a68', error: '#b2473a', sea: '#dde6ef' },
  },
  {
    id: 'sakura',
    ja: '桜',
    en: 'Sakura',
    colors: { background: '#f8f1f0', surface: '#fdf9f8', text: '#3a2a2d', primary: '#8e4459', accent: '#c0845a', secondary: '#6f8f63', error: '#b0443b', sea: '#ece9ee' },
  },
  {
    id: 'matcha',
    ja: '抹茶',
    en: 'Matcha',
    colors: { background: '#f0f2e7', surface: '#f9faf3', text: '#272d22', primary: '#445f34', accent: '#a9843f', secondary: '#5f8a4d', error: '#a6503a', sea: '#e1e9e3' },
  },
  {
    id: 'sumi',
    ja: '墨（ダーク）',
    en: 'Sumi (dark)',
    dark: true,
    colors: { background: '#1c1b19', surface: '#252320', text: '#ebe5d8', primary: '#8fa9cc', accent: '#cfa75d', secondary: '#93b47c', error: '#de8468', sea: '#1d2427' },
  },
  {
    id: 'mizuho',
    ja: '瑞穂',
    en: 'Mizuho',
    colors: { background: '#eef4f2', surface: '#f8fbfa', text: '#1e2c2a', primary: '#1f5a6b', accent: '#bd8a3a', secondary: '#4c8747', error: '#b24f3b', sea: '#cfe2e6' },
  },
];

export const COLOR_KEYS: (keyof ThemeColors)[] = ['background', 'surface', 'text', 'primary', 'accent', 'secondary', 'error', 'sea'];

export function presetById(id: string): ThemePreset {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[0];
}

export function resolveTheme(t: { preset: string; custom: Partial<ThemeColors> }): { colors: ThemeColors; preset: ThemePreset; dark: boolean } {
  const preset = presetById(t.preset);
  const colors = { ...preset.colors, ...t.custom };
  return { colors, preset, dark: luminance(colors.background) < 0.25 };
}

// ---------- colour maths ----------
export function hexToRgb(h: string): [number, number, number] {
  const s = h.replace('#', '');
  const v = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}
export function rgbToHex([r, g, b]: number[]): string {
  return '#' + [r, g, b].map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');
}
/** mix a toward b by t (0 = a, 1 = b) */
export function mix(a: string, b: string, t: number): string {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex(A.map((x, i) => x + (B[i] - x) * t));
}
export function rgba(h: string, a: number): string {
  const [r, g, b] = hexToRgb(h);
  return `rgba(${r},${g},${b},${a})`;
}
export function luminance(h: string): number {
  const c = hexToRgb(h).map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** readable ink on top of a colour */
export function onColor(bg: string): string {
  return contrast(bg, '#ffffff') >= contrast(bg, '#1a1a1a') ? '#fbf9f4' : '#1a1a1a';
}

/** All CSS custom properties derived from the base colours. */
export function themeTokens(c: ThemeColors, dark: boolean): Record<string, string> {
  return {
    '--paper': c.background,
    '--paper-2': mix(c.background, c.text, dark ? 0.07 : 0.05),
    '--paper-3': mix(c.background, c.text, dark ? 0.13 : 0.1),
    '--card': c.surface,
    '--ink': c.text,
    '--ink-2': mix(c.text, c.background, 0.18),
    '--ink-soft': mix(c.text, c.background, 0.42),
    '--ink-faint': mix(c.text, c.background, 0.6),
    '--line': mix(c.background, c.text, dark ? 0.2 : 0.15),
    '--line-soft': mix(c.background, c.text, dark ? 0.11 : 0.08),
    '--ai': c.primary,
    '--ai-hover': mix(c.primary, dark ? '#ffffff' : '#000000', 0.15),
    '--ai-soft': mix(c.background, c.primary, 0.14),
    '--on-primary': onColor(c.primary),
    '--matcha': c.secondary,
    '--matcha-soft': mix(c.surface, c.secondary, 0.2),
    '--shu': c.error,
    '--shu-soft': mix(c.surface, c.error, 0.16),
    '--kin': c.accent,
    '--sea': c.sea,
    '--map-tone-0': mix(c.surface, c.background, 0.0),
    '--map-tone-1': mix(c.surface, c.background, 0.45),
    '--map-tone-2': mix(c.surface, c.background, 0.8),
    '--map-tone-3': mix(c.surface, c.background, 0.25),
    '--map-stroke': mix(c.surface, c.text, dark ? 0.38 : 0.3),
    '--map-unassigned': mix(c.background, c.text, 0.2),
    '--map-unassigned-bg': mix(c.background, c.text, 0.05),
    '--label-halo': rgba(c.surface, 0.9),
    '--hl-hover-fill': rgba(c.accent, 0.3),
    '--hl-target-fill': rgba(c.accent, 0.55),
    '--hl-target-stroke': mix(c.accent, c.text, 0.45),
    '--hl-selected-fill': rgba(c.primary, 0.22),
    '--hl-correct-fill': rgba(c.secondary, 0.55),
    '--hl-correct-stroke': mix(c.secondary, c.text, 0.35),
    '--hl-wrong-fill': rgba(c.error, 0.45),
    '--glow-a': rgba(dark ? c.surface : '#ffffff', dark ? 0.5 : 0.9),
    '--glow-b': rgba(mix(c.background, c.accent, 0.3), 0.5),
    '--grain-opacity': dark ? '0.12' : '0.35',
    '--grain-blend': dark ? 'overlay' : 'multiply',
    '--shadow-ink': dark ? '0,0,0' : '60,50,30',
  };
}

export function applyTheme(t: { preset: string; custom: Partial<ThemeColors> }) {
  const { colors, dark } = resolveTheme(t);
  const root = document.documentElement;
  for (const [k, v] of Object.entries(themeTokens(colors, dark))) root.style.setProperty(k, v);
  root.style.colorScheme = dark ? 'dark' : 'light';
  root.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colors.background);
}
