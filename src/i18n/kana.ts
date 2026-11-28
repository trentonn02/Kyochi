// Furigana display transforms. Readings themselves come from the official 総務省 list (never derived from kanji).

export type FuriganaScript = 'hiragana' | 'katakana' | 'romaji';

export function hiraToKata(s: string): string {
  return s.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
}

const VOWEL: Record<string, string> = {};
const ROWS: [string, string][] = [
  ['a', 'あかさたなはまやらわがざだばぱぁゃ'],
  ['i', 'いきしちにひみりぎじぢびぴぃ'],
  ['u', 'うくすつぬふむゆるぐずづぶぷぅゅゔ'],
  ['e', 'えけせてねへめれげぜでべぺぇ'],
  ['o', 'おこそとのほもよろをごぞどぼぽぉょ'],
];
for (const [v, chars] of ROWS) for (const c of chars) VOWEL[c] = v;

/**
 * Replace long vowels with ー (とうきょう → とーきょー, ほっかいどう → ほっかいどー).
 * Rules: same vowel doubled (aa ii uu ee oo), おう→おー, えい→えー.
 * This is a pronunciation aid: across morpheme boundaries (e.g. こうみ 小海 = こ+うみ) the long mark is approximate.
 */
export function longVowelMarks(h: string): string {
  const out: string[] = [];
  for (let i = 0; i < h.length; i++) {
    const c = h[i];
    const prev = out.length ? out[out.length - 1] : '';
    const pv = prev === 'ー' ? null : VOWEL[prev];
    if (pv && ((c === 'あ' && pv === 'a') || (c === 'い' && (pv === 'i' || pv === 'e')) || (c === 'う' && (pv === 'u' || pv === 'o')) || (c === 'え' && pv === 'e') || (c === 'お' && pv === 'o'))) {
      out.push('ー');
    } else out.push(c);
  }
  return out.join('');
}

const ROMA: Record<string, string> = {
  きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo', しゃ: 'sha', しゅ: 'shu', しょ: 'sho', ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho',
  にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo', ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo', みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
  りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo', ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo', じゃ: 'ja', じゅ: 'ju', じょ: 'jo',
  びゃ: 'bya', びゅ: 'byu', びょ: 'byo', ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo', ぢゃ: 'ja', ぢゅ: 'ju', ぢょ: 'jo',
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o', か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so', た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no', は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo', や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro', わ: 'wa', ゐ: 'i', ゑ: 'e', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go', ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do', ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po', ゔ: 'vu', ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
};
const MACRON: Record<string, string> = { a: 'ā', i: 'ī', u: 'ū', e: 'ē', o: 'ō' };

/** Hepburn romanization. With longMarks, long vowels get macrons (Tōkyō); otherwise spelled as written (toukyou → tokyo style is NOT applied). */
export function toRomaji(h: string, longMarks: boolean): string {
  const src = longMarks ? longVowelMarks(h) : h;
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const two = src.slice(i, i + 2);
    if (ROMA[two]) {
      out += ROMA[two];
      i++;
    } else if (src[i] === 'っ') {
      const n = ROMA[src.slice(i + 1, i + 3)] ?? ROMA[src[i + 1]] ?? '';
      out += n.startsWith('ch') ? 't' : n[0] ?? '';
    } else if (src[i] === 'ー') {
      const last = out[out.length - 1];
      if (last && MACRON[last]) out = out.slice(0, -1) + MACRON[last];
    } else if (src[i] === 'ん' && /^[aiueoy]/.test(ROMA[src[i + 1]] ?? '')) {
      out += "n'";
    } else out += ROMA[src[i]] ?? src[i];
  }
  return out;
}

export interface FuriganaOptions {
  script: FuriganaScript;
  longVowelMark: boolean;
}

export function formatReading(h: string, o: FuriganaOptions): string {
  if (o.script === 'romaji') return toRomaji(h, o.longVowelMark);
  const s = o.longVowelMark ? longVowelMarks(h) : h;
  return o.script === 'katakana' ? hiraToKata(s) : s;
}
