import { useCallback } from 'react';
import { useApp } from '../app/context';

const S = {
  mode: ['世界モード', 'World mode'],
  toWorld: ['世界モードに切り替える', 'Switch to world mode'],
  toJapan: ['日本に戻る', 'Back to Japan'],
  continents: ['大陸', 'Continents'],
  soon: ['準備中', 'Coming soon'],
  stats: ['世界の記録', 'World progress'],
  toStudy: ['世界の学習', 'Study'],
  toJapanStats: ['日本の記録に戻る', 'Back to Japan'],
  countries: ['{n}か国', '{n} countries'],
  which: ['この国はどこでしょう？', 'Which country is this?'],
  newCountry: ['新しい国', 'New country'],
  typeHint: ['日本語でも英語でも答えられます', 'English or Japanese names are both accepted'],
  typeAnswer: ['国名を入力', 'Type the country'],
  randomNote: ['学習済みの国からランダムに出題します（{n}か国）', 'Random questions from countries you have studied ({n})'],
  randomEmpty: ['国を1つでも学習すると、ランダム学習ができるようになります', 'Random study opens up once you have studied a country'],
  doneBody: ['この大陸の今日の分は終わりです。日付が変わると、新しい国と復習の時期が来た国がまた出題されます。', 'Everything for this continent is finished today. New countries and due reviews will be back tomorrow.'],
  limitBody: ['今日はこれ以上段階が上がりません。練習は続けられますが、間違えた国は覚え直しになります。', 'No country here can move up a stage any more today. You can keep practicing, but countries you get wrong will be relearned.'],
  reset: ['この大陸の学習をリセット', 'Reset this continent'],
  resetNote: ['この大陸のすべての国が、まだ学習していない状態に戻ります。学習時間と回答数の記録は残ります。この操作は取り消せません。', 'Every country in this continent goes back to never studied. Your study time and review counts are kept. This can’t be undone.'],
  subregions: ['地域別の習熟度', 'Regions'],
  difficult: ['間違えやすい国', 'Most difficult countries'],
  reviewed: ['よく復習した国', 'Most reviewed countries'],
  setting: ['世界モードを表示', 'Show world mode'],
  settingNote: [
    '学習画面と記録画面に、世界の国を覚える「世界モード」への切り替えを表示します。日本の記録とは完全に別に保存され、オフにしても消えません。今のところクラウド同期やバックアップの対象外で、この端末だけに保存されます。地図：Natural Earth',
    'Adds a switch to “world mode”, for learning the countries of the world, on the Study and Progress screens. Its progress is stored completely apart from Japan’s and is kept when this is off. For now it isn’t part of cloud sync or backups: it stays on this device. Map: Natural Earth',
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
};
export const subregionName = (s: string, ja: boolean) => (ja ? SUBREGIONS[s] ?? s : s.replace('Middle', 'Central'));
