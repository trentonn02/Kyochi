import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { AtlasDB } from '../data/db';
import { judgeTyped, romajiToKana, canonRomaji } from './answer';

const db = new AtlasDB(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../public/data/units.json'), 'utf8')));
const U = (c: string) => db.unit(c)!;
const judge = (s: string, c: string) => judgeTyped(s, U(c), U(c).parent ? U(U(c).parent!) : null);

describe('typed answers — correct', () => {
  it('kanji, with or without suffix', () => {
    expect(judge('船橋市', '12204')).toBe('correct');
    expect(judge('船橋', '12204')).toBe('correct');
    expect(judge(' 船橋市 ', '12204')).toBe('correct');
  });
  it('kana (hiragana / katakana / long-vowel mark)', () => {
    expect(judge('ふなばし', '12204')).toBe('correct');
    expect(judge('フナバシシ', '12204')).toBe('correct');
    expect(judge('とうきょう', '13101')).toBe('wrong'); // 千代田区 ≠ 東京
    expect(judge('ちゅーおーく', '01101')).toBe('correct'); // 札幌市中央区
    expect(judge('さっぽろしちゅうおうく', '01101')).toBe('correct');
  });
  it('romaji in common spellings', () => {
    expect(judge('Funabashi', '12204')).toBe('correct');
    expect(judge('funabashi-shi', '12204')).toBe('correct');
    expect(judge('Funabashi City', '12204')).toBe('correct');
    expect(judge('hunabasi', '12204')).toBe('correct'); // Kunrei
    expect(judge('Chuo', '01101')).toBe('correct');
    expect(judge('chuuou', '01101')).toBe('correct');
    expect(judge('Chūō-ku', '01101')).toBe('correct');
  });
  it('any notation: small/full-size kana, ー or dashes, katakana, mixed kanji + kana', () => {
    for (const s of ['しょーないまち', 'しょうないまち', 'しようないまち', 'ショーナイマチ', 'ｼｮｰﾅｲﾏﾁ', 'しょ-ないまち', 'しょ－ない', 'しょーない', '庄内まち', 'しょうない町', 'Shonai', 'shounai-machi', 'syônai'])
      expect([s, judge(s, '06428')]).toEqual([s, 'correct']); // 庄内町
    expect(judge('ぎょーだし', '11206')).toBe('correct'); // 行田市
    expect(judge('ちゃたん', '47326')).toBe('correct'); // 北谷町
    expect(judge('りゅーおー', '25384')).toBe('correct'); // 竜王町
    expect(judge('しじょーなわて', '27229')).toBe('correct');
    expect(judge('ちゅーおーく', '01101')).toBe('correct');
    expect(judge('しょーない', '06428')).not.toBe('wrong');
    expect(judge('しょーなし', '06428')).toBe('close');
  });
  it('irregular official readings come from the data, not the kanji', () => {
    expect(judge('ゆすはらちょう', '39405')).toBe('correct'); // 檮原町
    expect(judge('梼原町', '39405')).toBe('correct'); // glyph variant
  });
});

describe('typed answers — 惜しい and wrong', () => {
  it('one kana off is close', () => {
    expect(judge('ふなばじ', '12204')).toBe('close');
    expect(judge('ふなはし', '12204')).toBe('close');
    expect(judge('funabaji', '12204')).toBe('close');
    expect(judge('船場市', '12204')).toBe('close');
  });
  it('more than one kana off / unrelated is wrong', () => {
    expect(judge('ふなはじ', '12204')).toBe('wrong');
    expect(judge('いちかわ', '12204')).toBe('wrong');
    expect(judge('Ichikawa', '12204')).toBe('wrong');
    expect(judge('市川市', '12204')).toBe('wrong');
    expect(judge('', '12204')).toBe('wrong');
  });
  it('identically named units answer the same way (name is what is asked)', () => {
    expect(judge('伊達市', '01233')).toBe('correct');
    expect(judge('伊達市', '07213')).toBe('correct');
  });
});

describe('romaji helpers', () => {
  it('converts like an IME', () => {
    expect(romajiToKana('funabashi')).toBe('ふなばし');
    expect(romajiToKana('sapporo')).toBe('さっぽろ');
    expect(romajiToKana('shinjuku')).toBe('しんじゅく');
    expect(romajiToKana('gunma')).toBe('ぐんま');
  });
  it('canonicalises spellings', () => {
    expect(canonRomaji('Tōkyō')).toBe(canonRomaji('toukyou'));
    expect(canonRomaji('Oosaka')).toBe(canonRomaji('Osaka'));
    expect(canonRomaji('Shinbashi')).toBe(canonRomaji('Shimbashi'));
  });
});
