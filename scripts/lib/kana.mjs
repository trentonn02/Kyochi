// Kana utilities used by the data build. Mirrors src/i18n/kana.ts (kept dependency-free).

export function toHiragana(s) {
  return [...s]
    .map((ch) => {
      const c = ch.charCodeAt(0);
      if (c >= 0x30a1 && c <= 0x30f6) return String.fromCharCode(c - 0x60);
      return ch;
    })
    .join('')
    .replace(/\s/g, '');
}

const SUFFIX_READINGS = {
  市: ['し'],
  町: ['まち', 'ちょう'],
  村: ['むら', 'そん'],
  区: ['く'],
  都: ['と'],
  道: ['どう'],
  府: ['ふ'],
  県: ['けん'],
};

/** Split a reading into stem + administrative suffix reading, e.g. 船橋市/ふなばしし → ふなばし + し. */
export function stripSuffixKana(name, kana, isPref = false) {
  if (isPref && name === '北海道') return { stem: kana, suffix: '' }; // 北海道 is not 北海 + 道
  const suf = name.slice(-1);
  for (const r of SUFFIX_READINGS[suf] ?? []) {
    if (kana.endsWith(r) && kana.length > r.length) return { stem: kana.slice(0, -r.length), suffix: r };
  }
  return null;
}

const TABLE = {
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

/** Hepburn romanization without macrons (long o/u collapsed), as used in common English place names. */
export function romanize(h) {
  let out = '';
  for (let i = 0; i < h.length; i++) {
    const two = h.slice(i, i + 2);
    let syl;
    if (TABLE[two]) {
      syl = TABLE[two];
      i++;
    } else if (h[i] === 'っ') {
      const next = TABLE[h.slice(i + 1, i + 3)] ?? TABLE[h[i + 1]] ?? '';
      out += next.startsWith('ch') ? 't' : next[0] ?? '';
      continue;
    } else if (h[i] === 'ー') {
      continue;
    } else {
      syl = TABLE[h[i]] ?? h[i];
    }
    out += syl;
  }
  return out.replace(/ou/g, 'o').replace(/oo/g, 'o').replace(/uu/g, 'u');
}

const YOUON_HEAD = 'きしちにひみりぎじぢびぴ';
const SMALL_OF = { や: 'ゃ', ゆ: 'ゅ', よ: 'ょ', つ: 'っ' };
const SOKUON_NEXT = 'かきくけこさしすせそたちつてとぱぴぷぺぽがぎぐげござじずぜぞだぢづでどばびぶべぼ';

/** English place-name spelling reduced to the shape `romanize` produces (no macrons/hyphens, long vowels collapsed). */
function canonEn(en) {
  return en
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/m(?=[bpm])/g, 'n')
    .replace(/oh(?=[^aiueo]|$)/g, 'o')
    .replace(/ou/g, 'o').replace(/oo/g, 'o').replace(/uu/g, 'u');
}

/**
 * The official 総務省 list sometimes writes 拗音/促音 with full-size kana (庄内町 しようない for しょうない).
 * Using the English name as evidence, restore the small kana: of all ways to shrink candidate や/ゆ/よ/つ, keep the one
 * whose romanization matches the English spelling — only when exactly one does and the reading as given doesn't.
 * Returns the (possibly) corrected stem reading.
 */
export function restoreSmallKana(stem, en) {
  if (!stem || !en) return stem;
  const target = canonEn(en);
  if (romanize(stem) === target) return stem;
  const cand = [];
  for (let i = 1; i < stem.length; i++) {
    const c = stem[i];
    if ('やゆよ'.includes(c) && YOUON_HEAD.includes(stem[i - 1])) cand.push(i);
    else if (c === 'つ' && SOKUON_NEXT.includes(stem[i + 1] ?? '')) cand.push(i);
  }
  if (!cand.length || cand.length > 8) return stem;
  const hits = [];
  for (let m = 1; m < 1 << cand.length; m++) {
    const chars = [...stem];
    cand.forEach((i, b) => { if (m & (1 << b)) chars[i] = SMALL_OF[chars[i]]; });
    const v = chars.join('');
    if (romanize(v) === target) hits.push(v);
  }
  return hits.length === 1 ? hits[0] : stem;
}
