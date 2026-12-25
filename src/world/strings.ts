import { useCallback } from 'react';
import { useApp } from '../app/context';

const S = {
  mode: ['世界モード', 'World mode'],
  toWorld: ['世界モードに切り替える', 'Switch to world mode'],
  toJapan: ['日本に戻る', 'Back to Japan'],
  continents: ['大陸', 'Continents'],
  stats: ['世界の記録', 'World progress'],
  toStudy: ['世界の学習', 'Study'],
  toJapanStats: ['日本の記録に戻る', 'Back to Japan'],
  wholeWorld: ['世界全体', 'Whole world'],
  allContinents: ['すべての大陸', 'All continents'],
  wholeNote: ['世界全体の地図で、学習済みの国（{n}か国）からランダムに出題します。結果はそれぞれの大陸の記録に入ります。', 'One map of the whole world, with random questions from every country you have studied ({n}). Results count toward each country’s continent.'],
  capNote: ['この大陸で、今日これ以上段階が上がらない国の割合です。練習段階を終えた国が追加練習で上がるのは1日1回までです。100%になると、今日の追加練習では上達しません（復習としては記録されます）。', 'The share of studied countries on this continent that can’t level up any more today. Each learned country can level up once a day from extra practice. At 100%, more practice today won’t raise levels (answers are still recorded).'],
  aside: ['学習対象外', 'Set aside'],
  tiers: ['大陸のランク', 'Continent tiers'],
  continentRank: ['大陸別の習熟度', 'Continents'],
  countries: ['{n}か国', '{n} countries'],
  which: ['この国はどこでしょう？', 'Which country is this?'],
  newCountry: ['新しい国', 'New country'],
  typeHint: ['日本語でも英語でも答えられます', 'English or Japanese names are both accepted'],
  typeAnswer: ['国名を入力', 'Type the country'],
  randomNote: ['学習済みの国からランダムに出題します（{n}か国）', 'Random questions from countries you have studied ({n})'],
  randomEmpty: ['国を1つでも学習すると、ランダム学習ができるようになります', 'Random study opens up once you have studied a country'],
  doneBody: ['日付が変わると、新しい国と復習の時期が来た国がまた出題されます。', 'New countries and due reviews will be back tomorrow.'],
  limitBody: ['今日はこれ以上段階が上がりません。練習は続けられますが、間違えた国は覚え直しになります。', 'No country here can move up a stage any more today. You can keep practicing, but countries you get wrong will be relearned.'],
  reset: ['この大陸の学習をリセット', 'Reset this continent'],
  resetNote: ['この大陸のすべての国が、まだ学習していない状態に戻ります。学習時間と回答数の記録は残ります。この操作は取り消せません。', 'Every country in this continent goes back to never studied. Your study time and review counts are kept. This can’t be undone.'],
  subregions: ['地域別の習熟度', 'Regions'],
  difficult: ['間違えやすい国', 'Most difficult countries'],
  reviewed: ['よく復習した国', 'Most reviewed countries'],
  zoomTiny: ['小さな国を拡大', 'Zoom in on the small countries'],
  zoomBack: ['大陸全体に戻る', 'Back to the whole continent'],
  tinySetting: ['とても小さな国（バチカン、小さな島国など）を含める', 'Include very small countries (Vatican City, small island countries)'],
  spellingSetting: ['つづりの間違いを許容する', 'Accept misspelled names'],
  spellingNote: ['国名の入力で、つづりが少し違っていても、どの国のことか明らかなら正解にします（例：「lichtenstien」→ Liechtenstein）。ほかの国の名前にも近いときは正解になりません。', 'When typing a country’s name, a misspelling counts as correct if it’s clear which country you meant (e.g. “lichtenstien” for Liechtenstein). It doesn’t if it’s just as close to another country’s name.'],
  misspelled: ['入力：{s}（つづりが少し違います）', 'You typed “{s}”: close enough'],
  setting: ['世界モードを表示', 'Show world mode'],
  settingNote: [
    '学習画面と記録画面に、世界の国を覚える「世界モード」への切り替えを表示します。日本の記録とは完全に別に保存され、オフにしても消えません。サインインしていれば、ほかの端末とも同期されます（書き出し・読み込みの対象には、まだ含まれません）。地図：Natural Earth',
    'Adds a switch to “world mode”, for learning the countries of the world, on the Study and Progress screens. Its progress is stored completely apart from Japan’s and is kept when this is off. It syncs to your other devices when you’re signed in, but isn’t part of exported files yet. Map: Natural Earth',
  ],
  failed: ['世界モードを読み込めませんでした', 'World mode could not be loaded'],
  retry: ['もう一度', 'Try again'],
} as const;
export type WorldKey = keyof typeof S;

/** World mode's own texts; anything shared with the main mode comes from useT. */
export function useW() {
  const { settings } = useApp();
  return useCallback((k: WorldKey, v: Record<string, string | number> = {}) => S[k][settings.lang === 'ja' ? 0 : 1].replace(/\{(\w+)\}/g, (_, x) => String(v[x] ?? '')), [settings.lang]);
}

const SUBREGIONS: Record<string, string> = {
  'Northern Africa': '北アフリカ',
  'Western Africa': '西アフリカ',
  'Middle Africa': '中部アフリカ',
  'Eastern Africa': '東アフリカ',
  'Southern Africa': '南部アフリカ',
  'Eastern Asia': '東アジア',
  'South-Eastern Asia': '東南アジア',
  'Southern Asia': '南アジア',
  'Central Asia': '中央アジア',
  'Western Asia': '西アジア',
  'Northern Europe': '北ヨーロッパ',
  'Western Europe': '西ヨーロッパ',
  'Eastern Europe': '東ヨーロッパ',
  'Southern Europe': '南ヨーロッパ',
  'Northern America': '北アメリカ北部',
  'Central America': '中央アメリカ',
  Caribbean: 'カリブ海地域',
  'South America': '南アメリカ',
  'Australia and New Zealand': 'オーストラリア・ニュージーランド',
  Melanesia: 'メラネシア',
  Micronesia: 'ミクロネシア',
  Polynesia: 'ポリネシア',
};
export const subregionName = (s: string, ja: boolean) => (ja ? SUBREGIONS[s] ?? s : s.replace('Middle', 'Central'));
