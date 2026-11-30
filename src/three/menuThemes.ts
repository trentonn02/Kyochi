// Main-menu themes. Exactly one is active (Settings.menuTheme).
//   paper  — the plain paper table (user colors apply)
//   oldmap — paper + 古地図 decoration (user colors apply)
//   lush   — green islands in an animated sea (user colors apply)
//   ukiyo / night / sumi / topo — complete looks with their own fixed colors: while one of them is on, the user's
//   main-menu colors are ignored (they are kept, and apply again when switching back to paper / oldmap / lush).
import type { ReliefColors } from './JapanRelief';

export type MenuTheme = 'paper' | 'oldmap' | 'lush' | 'ukiyo' | 'night' | 'sumi' | 'topo';
export const MENU_THEMES: MenuTheme[] = ['paper', 'oldmap', 'lush', 'ukiyo', 'night', 'sumi', 'topo'];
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
  /** land color for the flat 2D map on phones, and the 2D map's sea (page background) */
  flat: { land: string; sea: string };
}

const STYLES: Partial<Record<MenuTheme, ThemeStyle>> = {
  // 浮世絵: Prussian-blue sea lightening toward the coasts (bokashi), cream land, indigo outlines, vermilion accents
  ukiyo: {
    sea: true,
    stops: ['#efe2bf', '#f0e4c3', '#e9dcb3', '#d9d09f', '#bfc08f', '#9aa47e', '#7d8a72', '#cfd3d2', '#ffffff'],
    colors: { ocean: '#1d4a78', shallow: '#5d8fb5', shelfKm: 22, sky: '#efe4c8', lake: '#4d7fa8', borderOpacity: 0.7 },
    walls: ['#4b4636', '#2c3f5c', '#1d4a78'],
    border: '#1f2d4d',
    hover: '#c9452c',
    light: { sky: '#fff8e8', ground: '#d9cfb4', hemi: 1.55, sun: '#fff1d8', sunI: 1.6, exposure: 1.02 },
    floorShadow: 0,
    sheen: 0.06,
    flat: { land: '#f0e4c3', sea: '#1d4a78' },
  },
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
    flat: { land: '#1d2430', sea: '#08111f' },
  },
  // 墨絵: ink-wash grays on paper, darker on the mountains; the only color is vermilion
  sumi: {
    sea: false,
    stops: ['#eeebe4', '#ebe8e0', '#dcd9d1', '#c6c3bb', '#a9a59e', '#88847e', '#6a6661', '#4f4c48', '#3c3a37'],
    colors: { shelfKm: 0, lake: '#d5d7d6', borderOpacity: 0.45 },
    walls: ['#8f8b85', '#bdb9b2', '#dedad3'],
    border: '#34322f',
    hover: '#b8432f',
    light: { sky: '#ffffff', ground: '#dad7d0', hemi: 1.35, sun: '#ffffff', sunI: 2.1, exposure: 1.04 },
    floorShadow: 0.12,
    sheen: 0.2,
    flat: { land: '#ebe8e0', sea: '#f3f1ec' },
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

/** The fixed look of a theme, or null for the themes that follow the user's colors (paper, oldmap, lush). */
export function themeStyle(t: MenuTheme): ThemeStyle | null {
  return STYLES[t] ?? null;
}
/** Themes with a sea around the islands (dark/colored page background, readable cards for the corner UI). */
export const hasSea = (t: MenuTheme): boolean => t === 'lush' || !!STYLES[t]?.sea;
/** Swatches for the theme picker. */
export const THEME_SWATCH: Record<MenuTheme, [string, string, string]> = {
  paper: ['#f6f2e9', '#e3e2c9', '#c8bb9c'],
  oldmap: ['#f3ecdc', '#e6c878', '#c0392b'],
  lush: ['#3f8199', '#9cc082', '#6b9459'],
  ukiyo: ['#1d4a78', '#f0e4c3', '#c9452c'],
  night: ['#08111f', '#1d2430', '#ffd38a'],
  sumi: ['#f3f1ec', '#88847e', '#3c3a37'],
  topo: ['#dcecf3', '#dcebad', '#dcae78'],
};
