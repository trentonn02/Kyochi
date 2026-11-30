import { isMenuTheme, type MenuTheme } from '../three/menuThemes';
import type { Category, Scope } from '../data/types';
import type { FuriganaScript } from '../i18n/kana';
import type { Lang } from '../i18n/strings';
import { getMeta, setMeta } from '../storage/store';
import type { ThemeColors } from '../theme/theme';
import { DEFAULT_TRAVEL_COLORS, type TravelColors } from '../travel/travel';

export interface Settings {
  lang: Lang;
  furigana: boolean;
  furiganaScript: FuriganaScript;
  longVowelMark: boolean;
  showEnglish: boolean;
  animations: 'full' | 'reduced' | 'off';
  terrainExaggeration: number;
  mapLabels: 'auto' | 'all' | 'none';
  defaultScope: Scope;
  categories: Record<Category, boolean>;
  includeNorthern: boolean;
  /** Tokyo's remote islands (伊豆諸島・小笠原諸島): off = not quizzed and not drawn on the 2D maps */
  includeTokyoIslands: boolean;
  newPerDay: number;
  desiredRetention: number;
  /** no longer used: sessions now run until nothing is due (Anki-style); kept so old settings files still load */
  sessionSize: number;
  /** sound effects */
  sound: boolean;
  soundVolume: number; // 0..1
  /** visual theme: a preset id plus optional per-color overrides */
  theme: { preset: string; custom: Partial<ThemeColors> };
  /** width of the side panels (prefecture info, quiz panel, statistics) in px at 100% */
  sideWidth: number;
  /** main-menu 3D map: greener islands + animated ocean background (independent of the theme) */
  lushMenu: boolean;
  /** main menu: old-map decoration (washi, gold clouds, waves, seal) — kept in step with menuTheme for older versions */
  menuDecor: boolean;
  /** main-menu theme (one at a time); lushMenu / menuDecor mirror it for older app versions */
  menuTheme: MenuTheme;
  /** main-menu 3D map: vertical thickness of the island slab (world units ≈ km), independent of terrain exaggeration */
  islandThickness: number;
  /** study/review: zoom the map to each question's municipality (off = the map keeps the whole prefecture/region and your own zoom) */
  reviewAutoZoom: boolean;
  /** study screen: which side the question/answer panel is on */
  studySide: 'right' | 'left';
  /** study screen (experimental): the panel floats as a card beside the map instead of filling the edge */
  studyFloat: boolean;
  /** floating card's position/size (px in the study area) after the user moved/resized it; null = default placement */
  floatBox: { x: number; y: number; w: number; h: number } | null;
  /** maps with an island layout (Tokyo): show the island boxes */
  showIslands: boolean;
  /** desktop app: look for a new version when the app starts */
  autoCheckUpdates: boolean;
  /** main-menu 3D map colors (undefined = built-in color) */
  menuLook: MenuLook;
  /** named color presets saved by the user */
  savedThemes: { name: string; theme: Settings['theme'] }[];
  savedMenuLooks: { name: string; look: MenuPreset }[];
  /** study map: border width (multiplier of the default width, municipalities and prefectures alike) */
  borderStroke: number;
  /** study map: show the borders (municipalities and prefectures together) */
  borderLines: boolean;
  /** 2D maps: border colors, independent of the theme */
  borderColor: string;
  prefBorderColor: string;
  /** municipal / prefecture border colors while aerial photos are shown */
  satBorderColor: string;
  satPrefBorderColor: string;
  /** draw the borders between sub-prefectures (振興局・支庁) like prefecture borders */
  subprefBorders: boolean;
  /** study map: draw the surrounding prefectures darkened around the studied area */
  studyContext: boolean;
  /** how dark the surrounding prefectures are: 0 = invisible … 1 = black */
  contextOpacity: number;
  /** 2D maps: show GSI aerial photos (loaded online) under the municipalities */
  satellite: boolean;
  /** how strongly the municipality colors cover the photos: 0 = clear photo … 1 = opaque */
  satelliteFill: number;
  /** how much the photos are darkened: 0 = as is … 0.8 = very dark */
  satelliteDim: number;
  /** keep the overview photo when zooming (never load sharper tiles) */
  satelliteFixed: boolean;
  /** size of place names on the 2D maps (multiplier; zoom still enlarges them) */
  mapLabelScale: number;
  /** prefectures the learner is actively studying (shown on the study screen with their due reviews) */
  activePrefs: string[];
  /** review settings of individual prefectures (set on the study screen); others use newPerDay / desiredRetention */
  prefReview: Record<string, ReviewPrefs>;
  /** study calendar (heatmap) colors */
  heatPalette: HeatPalette;
  /** Travel Log colors per status (行ったことない = the map's normal look) */
  travelColors: TravelColors;
  /** Travel Log: show railway lines (国土数値情報 鉄道データ) on its maps */
  travelRail: boolean;
  /** Travel Log: show expressways (国土数値情報 高速道路時系列) on its maps */
  travelHighways: boolean;
  /** Travel Log: draw the borders between municipalities (hover/click work either way) */
  travelOutlines: boolean;
  /** Travel Log: place names on the maps */
  travelNames: boolean;
  /** study: show a fun fact (ひとこと) with the answer */
  funFacts: boolean;
  /** settings schema version, for one-time migrations */
  settingsVersion: number;
}

export type HeatPalette = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'lightblue' | 'purple' | 'pink' | 'brown';
/** four steps (fewest → most answers) per palette */
export const HEAT_PALETTES: Record<HeatPalette, [string, string, string, string]> = {
  red: ['#f4c4bd', '#e88c80', '#d4544a', '#a8302a'],
  orange: ['#f8d5b0', '#f2ab6c', '#e57f34', '#b85a17'],
  yellow: ['#f6ebaa', '#ecd56a', '#d9b72e', '#a88a12'],
  green: ['#d9e6a6', '#a9cf86', '#74b06a', '#3f8a4f'],
  blue: ['#c3d3ec', '#8aaad8', '#4f7cbd', '#2a5390'],
  lightblue: ['#c6e9f2', '#8dd0e3', '#4fb0cf', '#2482a3'],
  purple: ['#dccdea', '#b79ad6', '#8f68b8', '#643f8e'],
  pink: ['#f6cfe0', '#eda2c4', '#dc6ea2', '#b0437a'],
  brown: ['#e5d4c0', '#c9a684', '#a07650', '#6f4b2c'],
};

/** Main-menu map colors. Every color is optional: unset = the built-in color for the current mode. */
export interface MenuLook {
  /** island surface (lowland tint; mountains follow it) */
  land?: string;
  /** open sea (Lush Menu) */
  ocean?: string;
  /** water near the coast (Lush Menu) and how far it reaches (km, 0 = off) */
  shallow?: string;
  shelfKm: number;
  /** island thickness (the cut sides) */
  side?: string;
  /** background sky */
  sky?: string;
  /** prefecture outlines' opacity (0–1; unset = built-in 0.55) */
  borderOpacity?: number;
  /** lakes (unset = built-in color for the current mode) */
  lake?: string;
}
/** Everything a saved main-menu preset restores. */
export interface MenuPreset {
  lushMenu: boolean;
  /** saved since the themes became presets (older saves: from lushMenu) */
  menuTheme?: MenuTheme;
  terrainExaggeration: number;
  islandThickness: number;
  menuLook: MenuLook;
}
export const DEFAULT_MENU_LOOK: MenuLook = { shelfKm: 0 };

/** Review settings that can differ per prefecture. */
export interface ReviewPrefs {
  /** new places per day (-1 = no limit) */
  newPerDay: number;
  desiredRetention: number;
}
/** The review settings in effect for a prefecture: its own, or the defaults. */
export function reviewFor(s: Pick<Settings, 'newPerDay' | 'desiredRetention' | 'prefReview'>, pref: string): ReviewPrefs & { custom: boolean } {
  const own = s.prefReview?.[pref];
  return own ? { ...own, custom: true } : { newPerDay: s.newPerDay, desiredRetention: s.desiredRetention, custom: false };
}
export const SHELF_RANGE: [number, number] = [0, 120];
export const STROKE_RANGE: [number, number] = [0.25, 4];

export const SIDE_WIDTH_DEFAULT = 380;
/** Terrain exaggeration (×) — mountain height only. */
export const TERRAIN_DEFAULT = 5;
export const TERRAIN_RANGE: [number, number] = [1, 20];
/** Island thickness (km). The previous fixed slab thickness was 10; the new default is half of it. */
export const THICKNESS_DEFAULT = 5;
export const THICKNESS_RANGE: [number, number] = [1, 20];
export const SIDE_WIDTH_RANGE: [number, number] = [300, 600];

export const DEFAULT_SETTINGS: Settings = {
  lang: 'ja',
  furigana: true,
  furiganaScript: 'hiragana',
  longVowelMark: false,
  showEnglish: true,
  animations: 'full',
  terrainExaggeration: TERRAIN_DEFAULT,
  mapLabels: 'auto',
  defaultScope: { type: 'pref', code: '13' },
  categories: { city: true, town: true, village: true, specialWard: true, cityWard: true },
  includeNorthern: false,
  includeTokyoIslands: true,
  newPerDay: 20,
  desiredRetention: 0.9,
  sessionSize: 20,
  sound: true,
  soundVolume: 0.6,
  theme: { preset: 'washi', custom: {} },
  sideWidth: SIDE_WIDTH_DEFAULT,
  lushMenu: false,
  menuDecor: true,
  menuTheme: 'oldmap',
  islandThickness: THICKNESS_DEFAULT,
  reviewAutoZoom: false,
  studySide: 'right',
  studyFloat: false,
  floatBox: null,
  showIslands: true,
  autoCheckUpdates: true,
  menuLook: DEFAULT_MENU_LOOK,
  savedThemes: [],
  savedMenuLooks: [],
  borderStroke: 1,
  borderLines: true,
  borderColor: '#b9ae98',
  prefBorderColor: '#5c574c',
  satBorderColor: '#d9d3c3',
  satPrefBorderColor: '#f4f1ea',
  subprefBorders: false,
  studyContext: false,
  contextOpacity: 0.3,
  satellite: false,
  satelliteFill: 0.15,
  satelliteDim: 0,
  satelliteFixed: false,
  mapLabelScale: 1,
  activePrefs: [],
  prefReview: {},
  heatPalette: 'green',
  travelColors: DEFAULT_TRAVEL_COLORS,
  travelRail: false,
  travelHighways: false,
  travelOutlines: true,
  travelNames: true,
  funFacts: true,
  settingsVersion: 3,
};

const LS_KEY = 'kyouchi.settings';

/** Synchronous boot value (localStorage mirror) so the first paint uses the right language. */
export function bootSettings(): Settings {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) return merge(JSON.parse(raw));
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_SETTINGS };
}

export async function loadSettings(): Promise<Settings> {
  const s = await getMeta<Partial<Settings>>('settings');
  return s ? merge(s) : bootSettings();
}

export async function saveSettings(s: Settings): Promise<void> {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
  await setMeta('settings', s);
}

/** Settings that depend on this screen/computer and are not copied between devices by cloud sync. */
export const LOCAL_ONLY_SETTINGS: (keyof Settings)[] = ['sideWidth', 'studySide', 'studyFloat', 'floatBox', 'autoCheckUpdates'];

/** Fill in defaults / migrate (used for settings received from another device). */
export const normalizeSettings = (s: Partial<Settings>): Settings => merge(s);

function merge(s: Partial<Settings>): Settings {
  const out: Settings = {
    ...DEFAULT_SETTINGS,
    ...s,
    categories: { ...DEFAULT_SETTINGS.categories, ...(s.categories ?? {}) },
    theme: { preset: s.theme?.preset ?? DEFAULT_SETTINGS.theme.preset, custom: { ...(s.theme?.custom ?? {}) } },
    menuLook: { ...DEFAULT_MENU_LOOK, ...(s.menuLook ?? {}) },
    savedThemes: Array.isArray(s.savedThemes) ? s.savedThemes : [],
    savedMenuLooks: Array.isArray(s.savedMenuLooks) ? s.savedMenuLooks : [],
    activePrefs: Array.isArray(s.activePrefs) ? s.activePrefs : [],
    prefReview: s.prefReview && typeof s.prefReview === 'object' ? { ...s.prefReview } : {},
    heatPalette: s.heatPalette && s.heatPalette in HEAT_PALETTES ? s.heatPalette : DEFAULT_SETTINGS.heatPalette,
    travelColors: { ...DEFAULT_TRAVEL_COLORS, ...(s.travelColors && typeof s.travelColors === 'object' ? s.travelColors : {}) },
    // before themes were presets: the Lush Menu and old-map toggles (old map was on by default)
    menuTheme: isMenuTheme(s.menuTheme) ? s.menuTheme : s.lushMenu ? 'lush' : s.menuDecor === false ? 'paper' : 'oldmap',
  };
  const v = s.settingsVersion ?? 1;
  // v1/v2 → v3: terrain default is now 5× (users still on an old default — ×14 or ×10 — move to it),
  // island thickness becomes a setting, and the former 'lush' theme preset becomes the independent Lush Menu toggle.
  if (v < 3) {
    if (s.terrainExaggeration === 14 || s.terrainExaggeration === 10 || s.terrainExaggeration == null) out.terrainExaggeration = TERRAIN_DEFAULT;
    out.islandThickness = s.islandThickness ?? THICKNESS_DEFAULT;
    if (s.theme?.preset === 'lush') {
      out.lushMenu = true;
      out.menuTheme = 'lush';
      out.theme = { preset: 'mizuho', custom: out.theme.custom }; // same colors as the old preset
    }
    out.settingsVersion = 3;
  }
  return out;
}

/** Switch the main-menu theme, keeping the older lushMenu / menuDecor flags in step (other devices on older versions). */
export function withMenuTheme(s: Settings, menuTheme: MenuTheme): Settings {
  return { ...s, menuTheme, lushMenu: menuTheme === 'lush', menuDecor: menuTheme === 'oldmap' };
}
