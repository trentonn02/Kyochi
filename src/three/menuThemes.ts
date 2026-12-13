// Main-menu themes. Exactly one is active (Settings.menuTheme).
//   paper  — the plain paper table (user colors apply)
//   lush   — green islands in an animated sea (user colors apply)
//   candy — a playful sweet-shop look: pastel sherbet land, a soda sea under a cotton-candy sky
//   night / topo / candy — complete looks with their own fixed colors: while one of them is on, the user's main-menu colors
//   are ignored (they are kept, and apply again when switching back to paper / lush).
// Removed themes (old map, ukiyo-e, sumi-e) saved on any device fall back to the default (see settings.ts).
import type { ReliefColors } from './JapanRelief';

export type MenuTheme = 'paper' | 'lush' | 'night' | 'topo' | 'candy';
export const MENU_THEMES: MenuTheme[] = ['topo', 'paper', 'lush', 'night', 'candy'];
export const isMenuTheme = (v: unknown): v is MenuTheme => typeof v === 'string' && (MENU_THEMES as string[]).includes(v);

/** A fixed look for the 3D map (see JapanRelief.setTheme). */
export interface ThemeStyle {
  /** animated sea plane around the islands (else the page shows through: the paper table) */
  sea: boolean;
  /** land color by elevation, at -50, 0, 100, 400, 900, 1500, 2200, 2900, 3800 m */
  stops: string[];
  colors: ReliefColors;
  /** cut sides of the islands: top edge, middle, bottom */
  walls: [string, string, string];
  border: string;
  hover: string;
  light: { sky: string; ground: string; hemi: number; sun: string; sunI: number; exposure: number };
  /** shadow strength on the table (paper themes) */
  floorShadow: number;
  /** how much the sea reflects the sky at grazing angles (lush = 0.2) */
  sheen: number;
  /** contour lines every this many meters (index line every 5th) */
  contours?: { every: number; color: string };
  /** city lights by population (night) */
  cityLights?: string;
  /** a 3D moon in the sky (night) */
  moon?: boolean;
  /** land color for the flat 2D map on phones, and the 2D map's sea (page background) */
  flat: { land: string; sea: string };
}

const STYLES: Partial<Record<MenuTheme, ThemeStyle>> = {
  // 夜景: dark land and sea under moonlight; every town glows by its population
  night: {
    sea: true,
    stops: ['#242d3b', '#26303e', '#293342', '#2c3644', '#303946', '#353d48', '#3c424c', '#4b4f56', '#6a6d72'],
    colors: { ocean: '#08111f', shallow: '#0d1a2e', shelfKm: 0, sky: '#040913', lake: '#0b1627', borderOpacity: 0.42 },
    walls: ['#161c26', '#0e1522', '#08111f'],
    border: '#6d7f9c',
    hover: '#ffcf70',
    light: { sky: '#9db2de', ground: '#141b27', hemi: 0.55, sun: '#c6d6ff', sunI: 0.75, exposure: 1.0 },
    floorShadow: 0,
    sheen: 0.07,
    cityLights: '#ffd38a',
    moon: true,
    flat: { land: '#1d2430', sea: '#08111f' },
  },
  // キャンディ: not a real landscape at all — mint and pistachio lowlands, lemon and peach hills, strawberry and
  // grape mountains with frosted tops, white sugar stripes for contours, islands cut like a layer cake (strawberry,
  // vanilla cream, chocolate) in a fizzy soda sea under a cotton-candy sky
  candy: {
    sea: true,
    // (strongly saturated: the scene's filmic tone mapping softens them back to sherbet)
    stops: ['#3fdcae', '#4fe6b4', '#8ff07a', '#ffe14a', '#ffa95c', '#ff7fa8', '#ee62bf', '#a77cf7', '#fff4fb'],
    colors: { ocean: '#5cc8d8', shallow: '#a6f2e2', shelfKm: 14, sky: '#ffd6ec', lake: '#86dcf7', borderOpacity: 0.7 },
    walls: ['#ff9cc3', '#fff1d8', '#86553f'],
    border: '#e0559b',
    hover: '#ff9f1c',
    light: { sky: '#fff2fa', ground: '#ffe0ef', hemi: 1.25, sun: '#fffaf2', sunI: 1.45, exposure: 1.0 },
    floorShadow: 0,
    sheen: 0.32,
    contours: { every: 400, color: '#ffffff' },
    flat: { land: '#c8f2b0', sea: '#a6e8ec' },
  },
  // 地形図: survey-map elevation tints with contour lines on a pale blue sea
  topo: {
    sea: false,
    stops: ['#c5e0b0', '#c8e2ad', '#dcebad', '#f1e9a6', '#ecd08f', '#dcae78', '#c58f66', '#b9a79c', '#f4f2ef'],
    colors: { shelfKm: 0, lake: '#9ccbe0', borderOpacity: 0.75 },
    walls: ['#b9a888', '#d6cbb4', '#eae4d6'],
    border: '#6a4c7c',
    hover: '#d2602f',
    light: { sky: '#ffffff', ground: '#d6d4c8', hemi: 1.3, sun: '#fffaf0', sunI: 2.0, exposure: 1.03 },
    floorShadow: 0.1,
    sheen: 0.2,
    contours: { every: 100, color: '#8a5f3c' },
    flat: { land: '#c8e2ad', sea: '#dcecf3' },
  },
};

/** The fixed look of a theme, or null for the themes that follow the user's colors (paper, lush). */
export function themeStyle(t: MenuTheme): ThemeStyle | null {
  return STYLES[t] ?? null;
}
/** Themes with a sea around the islands (dark/colored page background, readable cards for the corner UI). */
export const hasSea = (t: MenuTheme): boolean => t === 'lush' || !!STYLES[t]?.sea;
/** Swatches for the theme picker. */
export const THEME_SWATCH: Record<MenuTheme, [string, string, string]> = {
  paper: ['#f6f2e9', '#e3e2c9', '#c8bb9c'],
  lush: ['#3f8199', '#9cc082', '#6b9459'],
  night: ['#08111f', '#1d2430', '#ffd38a'],
  topo: ['#dcecf3', '#dcebad', '#dcae78'],
  candy: ['#ffd6ec', '#aef0d3', '#ff9cc3'],
};
