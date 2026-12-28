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
  /** main-menu map: always tint prefectures by their mastery tier (bronze / silver / gold / diamond), not only on hover */
  menuTiers: boolean;
  /** main-menu map: the hovered prefecture shows its tier color (when tiers aren't always shown) */
  menuTiersHover: boolean;
  /** main menu: prefecture outlines (separate from the tier colors) */
  menuOutlines: boolean;
  /** main menu: rivers, and how strongly they're drawn (0.1–1) */
  menuRivers: boolean;
  menuRiverOpacity: number;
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
  /** draw the rivers (一級・二級河川) on the 2D maps (the 3D main menu always shows them) */
  showRivers: boolean;
  /** 2D maps (study, prefecture maps): rivers' opacity (0.1–1) */
  riverOpacity: number;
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
  /** travel log: count passed-through places in the visited share and prefecture count (off by default) */
  travelIncludePassed: boolean;
  /** random study: each question on its own prefecture's map ('separate'), or the whole map of Japan ('combined') */
  randomLayout: 'separate' | 'combined';
  /** random study: questions in a row from one prefecture before moving to another (1–10) */
  randomPerPref: number;
  /** random study: prefectures switched off (left out of the question pool); newly studied ones are in by default */
  randomOff: string[];
  /** random study: question formats switched off ('choice' | 'typed' | 'locate'); at least one stays on */
  randomFormatsOff: string[];
  /** study: show a fun fact (ひとこと) with the answer */
  funFacts: boolean;
  /** the optional world mode (src/world): its switches on the Study and Progress screens */
  worldMode: boolean;
  /** world mode: also ask about countries too small to see on the continent (Vatican City, small island countries) */
  worldTiny: boolean;
  /** world mode: continents set aside (all are studied otherwise) */
  worldOff: string[];
  /** world mode: a typed name that is misspelled but clearly means the right country counts as correct */
  worldSpelling: boolean;
  /** world mode: how the maps are drawn — sizes compared truly, or Mercator (larger away from the equator) */
  worldProjection: 'equal' | 'mercator';
  /** world mode, random study and "Whole world": as randomPerPref / randomOff / randomFormatsOff, for continents */
  worldPerContinent: number;
  worldRandomOff: string[];
  worldFormatsOff: string[];
  /** time zone the study day is counted in (IANA name, e.g. "Asia/Tokyo"; '' = this device's time zone) */
  dayTimeZone: string;
  /** hour (0–23) at which a new study day starts: daily limits reset, "today" moves on (see srs/day.ts) */
  dayStartHour: number;
  /** Social: the name others see on this learner's shared profile */
  profileName: string;
  /** Social: this learner's profile code (random, made once; '' = none yet) */
  profileCode: string;
  /** Social: publish the profile (name + whatever is shared below) — needs cloud sync */
  shareProfile: boolean;
  /** Social: what the shared profile includes */
  shareProgress: boolean;
  shareTravel: boolean;
  /** Social: profiles added by code (name as last seen) */
  friends: { code: string; name: string }[];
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
  // a device's first start uses the topographic theme (see merge() for older saved settings)
  menuDecor: false,
  menuTheme: 'topo',
  menuTiers: false,
  menuTiersHover: true,
  menuOutlines: true,
  menuRivers: true,
  menuRiverOpacity: 0.6,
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
  showRivers: true,
  riverOpacity: 1,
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
  travelIncludePassed: false,
  randomLayout: 'separate',
  randomPerPref: 1,
  randomOff: [],
  randomFormatsOff: [],
  funFacts: true,
  worldMode: true,
  worldTiny: true,
  worldOff: [],
  worldSpelling: false,
  worldProjection: 'equal',
  worldPerContinent: 1,
  worldRandomOff: [],
  worldFormatsOff: [],
  dayTimeZone: '',
  dayStartHour: 0,
  profileName: '',
  profileCode: '',
  shareProfile: false,
  shareProgress: true,
  shareTravel: true,
  friends: [],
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
  lastSaved = s ? merge(s) : bootSettings();
  return lastSaved;
}

// ---- per-setting change times (cloud sync merges settings one setting at a time, newest change wins) ----
/** When each setting was last changed on this device (or received from another one), epoch ms. Settings in
 *  NESTED_SETTINGS also have a time per entry, under "<setting>:<entry>" (e.g. "prefReview:13"). */
export type FieldStamps = Record<string, number | undefined>;
/** settings that sync one entry at a time: each prefecture's review settings are merged on their own */
export const NESTED_SETTINGS: (keyof Settings)[] = ['prefReview'];
const SUB_SEP = ':';
const entriesOf = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const LS_FIELD_STAMPS = 'kyouchi.settings.fieldStamps';
let lastSaved: Settings | null = null;

export function fieldStamps(): FieldStamps {
  try {
    const raw = localStorage.getItem(LS_FIELD_STAMPS);
    return raw ? (JSON.parse(raw) as FieldStamps) : {};
  } catch {
    return {};
  }
}

/**
 * Change time of every synced setting. A setting changed before per-setting times existed has no time of its own:
 * if it differs from the default it counts as changed when the settings were last saved (`docStamp`), else never (0).
 */
export function effectiveStamps(s: Settings, docStamp: number): FieldStamps {
  const own = fieldStamps();
  const out: FieldStamps = {};
  for (const k of Object.keys(s) as (keyof Settings)[]) {
    if (LOCAL_ONLY_SETTINGS.includes(k)) continue;
    out[k] = own[k] ?? (JSON.stringify(s[k]) !== JSON.stringify(DEFAULT_SETTINGS[k]) ? docStamp : 0);
    if (!NESTED_SETTINGS.includes(k)) continue;
    // each entry: its own time (entries from before per-entry times: the setting's time); removed entries keep theirs
    for (const e of Object.keys(entriesOf(s[k]))) out[k + SUB_SEP + e] = own[k + SUB_SEP + e] ?? out[k];
    for (const sk of Object.keys(own)) if (sk.startsWith(k + SUB_SEP) && !(sk in out)) out[sk] = own[sk];
  }
  return out;
}

/**
 * Save the settings. Each setting that changed gets a change time: now for a local edit, or — for settings received
 * by cloud sync — the time it was changed on the other device (`remote`).
 */
export async function saveSettings(s: Settings, remote?: FieldStamps): Promise<void> {
  const prev = lastSaved ?? bootSettings();
  const stamps = fieldStamps();
  const now = Date.now();
  let changed = false;
  for (const k of Object.keys(s) as (keyof Settings)[]) {
    if (JSON.stringify(s[k]) === JSON.stringify(prev[k])) continue;
    stamps[k] = remote?.[k] ?? now;
    changed = true;
    if (!NESTED_SETTINGS.includes(k)) continue;
    const a = entriesOf(prev[k]), b = entriesOf(s[k]);
    for (const e of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (JSON.stringify(a[e]) === JSON.stringify(b[e])) continue;
      stamps[k + SUB_SEP + e] = remote?.[k + SUB_SEP + e] ?? remote?.[k] ?? now;
    }
  }
  lastSaved = s;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(s));
    if (changed) localStorage.setItem(LS_FIELD_STAMPS, JSON.stringify(stamps));
  } catch {
    /* ignore */
  }
  await setMeta('settings', s);
}

/** Settings that depend on this screen/computer and are not copied between devices by cloud sync. */
export const LOCAL_ONLY_SETTINGS: (keyof Settings)[] = ['sideWidth', 'studySide', 'studyFloat', 'floatBox', 'autoCheckUpdates'];

/** Fill in defaults / migrate (used for settings received from another device). */
export const normalizeSettings = (s: Partial<Settings>): Settings => merge(s);

export const RANDOM_PER_PREF_RANGE: [number, number] = [1, 10];
export const clampPerPref = (n: unknown): number =>
  typeof n === 'number' && isFinite(n) ? Math.min(RANDOM_PER_PREF_RANGE[1], Math.max(RANDOM_PER_PREF_RANGE[0], Math.round(n))) : 1;

const codeList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((c) => typeof c === 'string') : []);
/** question formats switched off: at most two of the three */
const formatList = (v: unknown): string[] => [...new Set(codeList(v).filter((c) => c === 'choice' || c === 'typed' || c === 'locate'))].slice(0, 2);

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
    worldOff: codeList(s.worldOff),
    worldPerContinent: clampPerPref(s.worldPerContinent),
    worldRandomOff: codeList(s.worldRandomOff),
    worldFormatsOff: formatList(s.worldFormatsOff),
    worldProjection: s.worldProjection === 'mercator' ? 'mercator' : 'equal',
    prefReview: s.prefReview && typeof s.prefReview === 'object' ? { ...s.prefReview } : {},
    heatPalette: s.heatPalette && s.heatPalette in HEAT_PALETTES ? s.heatPalette : DEFAULT_SETTINGS.heatPalette,
    travelColors: { ...DEFAULT_TRAVEL_COLORS, ...(s.travelColors && typeof s.travelColors === 'object' ? s.travelColors : {}) },
    menuTiers: s.menuTiers === true,
    menuTiersHover: s.menuTiersHover !== false,
    menuOutlines: s.menuOutlines !== false,
    menuRivers: s.menuRivers !== false,
    menuRiverOpacity: typeof s.menuRiverOpacity === 'number' && isFinite(s.menuRiverOpacity) ? Math.min(1, Math.max(0.1, s.menuRiverOpacity)) : 0.6,
    riverOpacity: typeof s.riverOpacity === 'number' && isFinite(s.riverOpacity) ? Math.min(1, Math.max(0.1, s.riverOpacity)) : 1,
    randomLayout: s.randomLayout === 'combined' ? 'combined' : 'separate',
    randomPerPref: clampPerPref(s.randomPerPref),
    randomOff: codeList(s.randomOff),
    randomFormatsOff: formatList(s.randomFormatsOff),
    dayTimeZone: typeof s.dayTimeZone === 'string' ? s.dayTimeZone : '',
    dayStartHour: typeof s.dayStartHour === 'number' && s.dayStartHour >= 0 && s.dayStartHour <= 23 ? Math.floor(s.dayStartHour) : 0,
    profileName: typeof s.profileName === 'string' ? s.profileName.slice(0, 40) : '',
    profileCode: typeof s.profileCode === 'string' && /^[A-Z0-9]{8}$/.test(s.profileCode) ? s.profileCode : '',
    shareProfile: s.shareProfile === true,
    shareProgress: s.shareProgress !== false,
    shareTravel: s.shareTravel !== false,
    friends: Array.isArray(s.friends)
      ? s.friends.filter((f) => f && typeof f.code === 'string' && /^[A-Z0-9]{8}$/.test(f.code)).map((f) => ({ code: f.code, name: typeof f.name === 'string' ? f.name : '' }))
      : [],
    // a removed theme (old map, ukiyo-e, sumi-e) becomes the default; settings from before themes were presets
    // follow their Lush Menu toggle
    menuTheme: isMenuTheme(s.menuTheme) ? s.menuTheme : s.menuTheme == null && s.lushMenu ? 'lush' : DEFAULT_SETTINGS.menuTheme,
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
  return { ...s, menuTheme, lushMenu: menuTheme === 'lush', menuDecor: false };
}
