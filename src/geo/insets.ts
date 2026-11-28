// Inset panels for prefectures whose territory spans very remote islands. Insets are additional views of the SAME
// features (same codes): hovering/clicking inside an inset selects the same administrative unit as in the main panel.
// Nothing is moved or omitted — remote islands are shown at their true shape inside their own frames.

export interface Inset {
  id: string;
  ja: string;
  en: string;
  bbox: [number, number, number, number]; // lon/lat
  /** layout weight: large insets get a tall frame, small ones share a row */
  size: 'l' | 'm' | 's';
}

export interface PrefInsets {
  /** codes shown only in insets (excluded when fitting the main panel) */
  insetOnly: string[];
  insets: Inset[];
}

/**
 * Mosaic layout (single-prefecture map of 東京都), following the conventional Tokyo reference map:
 * mainland on top; every island municipality in its own box at the SAME scale as the mainland (with a 50 km scale
 * bar), packed into the sea area below-left; the far-off islands in a compact strip at the bottom (own scales).
 * Coordinates are in a 960 × 820 virtual canvas that is scaled to the available space.
 */
export interface MosaicBox {
  id: string;
  ja: string;
  en: string;
  rect: [number, number, number, number];
  /** common-scale boxes: this lon/lat is placed at `at` (fractions of the box) */
  anchor?: [number, number];
  at?: [number, number];
  /** own-scale boxes (remote islands): fit this lon/lat bbox */
  fit?: [number, number, number, number];
}
export interface Mosaic {
  canvas: [number, number];
  /** region of the canvas the mainland is fitted into */
  mainland: [number, number, number, number];
  scaleBar: { x: number; y: number; km: number };
  boxes: MosaicBox[];
}

export const PREF_MOSAIC: Record<string, Mosaic> = {
  '13': {
    canvas: [960, 820],
    mainland: [0, 0, 960, 505],
    scaleBar: { x: 700, y: 497, km: 20 },
    boxes: [
      { id: 'toshima', ja: '利島村', en: 'Toshima', rect: [62, 306, 128, 52], anchor: [139.28, 34.523], at: [0.72, 0.55] },
      { id: 'niijima', ja: '新島村', en: 'Niijima', rect: [14, 368, 174, 214], anchor: [139.246, 34.397], at: [0.6, 0.55] },
      { id: 'kozushima', ja: '神津島村', en: 'Kozushima', rect: [4, 624, 124, 106], anchor: [139.1475, 34.2145], at: [0.42, 0.6] },
      { id: 'oshima', ja: '大島町', en: 'Oshima', rect: [205, 407, 180, 180], anchor: [139.3995, 34.7385], at: [0.52, 0.55] },
      { id: 'miyake', ja: '三宅村', en: 'Miyake', rect: [145, 600, 130, 130], anchor: [139.5215, 34.0855], at: [0.5, 0.58] },
      { id: 'mikura', ja: '御蔵島村', en: 'Mikurajima', rect: [288, 600, 100, 130], anchor: [139.6045, 33.8765], at: [0.5, 0.6] },
      { id: 'hachijo', ja: '八丈町', en: 'Hachijo', rect: [398, 516, 236, 214], anchor: [139.767, 33.103], at: [0.56, 0.55] },
      { id: 'aogashima', ja: '青ヶ島村', en: 'Aogashima', rect: [398, 624, 90, 106], anchor: [139.7675, 32.4585], at: [0.5, 0.62] },
      { id: 'chichijima', ja: '小笠原村 父島列島', en: 'Ogasawara: Chichijima group', rect: [652, 520, 128, 210], anchor: [142.19, 27.075], at: [0.5, 0.55] },
      { id: 'hahajima', ja: '母島列島', en: 'Hahajima group', rect: [792, 520, 166, 210], anchor: [142.16, 26.635], at: [0.5, 0.55] },
      { id: 'mukojima', ja: '聟島列島', en: 'Mukojima group', rect: [2, 744, 156, 74], fit: [142.08, 27.56, 142.25, 27.74] },
      { id: 'nishinoshima', ja: '西之島', en: 'Nishinoshima', rect: [162, 744, 156, 74], fit: [140.855, 27.225, 140.9, 27.265] },
      { id: 'iwo', ja: '火山列島', en: 'Volcano Islands', rect: [322, 744, 156, 74], fit: [141.15, 24.18, 141.55, 25.48] },
      { id: 'minamitori', ja: '南鳥島', en: 'Minamitorishima', rect: [482, 744, 156, 74], fit: [153.96, 24.275, 153.995, 24.3] },
      { id: 'okinotori', ja: '沖ノ鳥島', en: 'Okinotorishima', rect: [642, 744, 156, 74], fit: [136.04, 20.405, 136.115, 20.44] },
      { id: 'torishima', ja: '鳥島ほか（所属未定地）', en: 'Torishima etc. (unassigned)', rect: [802, 744, 156, 74], fit: [139.75, 29.75, 140.4, 31.95] },
    ],
  },
};

export const PREF_INSETS: Record<string, PrefInsets> = {
  // 東京都: 伊豆諸島 and 小笠原諸島 lie up to ~1,800 km from central Tokyo.
  // Layout: the Izu chain in a tall frame, Ogasawara's inhabited islands in a medium frame, and the remote
  // islands (some of them single rocks) in small frames of their own.
  '13': {
    insetOnly: ['13361', '13362', '13363', '13364', '13381', '13382', '13401', '13402', '13421'],
    insets: [
      { id: 'izu', ja: '伊豆諸島', en: 'Izu Islands', bbox: [138.75, 32.4, 139.9, 34.85], size: 'l' },
      { id: 'ogasawara', ja: '小笠原諸島（父島・母島列島）', en: 'Ogasawara Islands', bbox: [142.03, 26.5, 142.3, 27.75], size: 'm' },
      { id: 'torishima', ja: '鳥島・須美寿島ほか（所属未定地）', en: 'Torishima etc. (unassigned)', bbox: [139.75, 29.75, 140.4, 31.95], size: 's' },
      { id: 'nishinoshima', ja: '西之島', en: 'Nishinoshima', bbox: [140.855, 27.225, 140.9, 27.265], size: 's' },
      { id: 'iwo', ja: '火山列島', en: 'Volcano Islands', bbox: [141.15, 24.18, 141.55, 25.48], size: 's' },
      { id: 'minamitori', ja: '南鳥島', en: 'Minamitorishima', bbox: [153.96, 24.275, 153.995, 24.3], size: 's' },
      { id: 'okinotori', ja: '沖ノ鳥島', en: 'Okinotorishima', bbox: [136.04, 20.405, 136.115, 20.44], size: 's' },
    ],
  },
};
