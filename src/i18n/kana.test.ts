import { describe, expect, it } from 'vitest';
import { formatReading, longVowelMarks, toRomaji } from './kana';

describe('furigana formatting', () => {
  it('long vowels', () => {
    expect(longVowelMarks('とうきょう')).toBe('とーきょー');
    expect(longVowelMarks('ほっかいどう')).toBe('ほっかいどー');
    expect(longVowelMarks('せんだい')).toBe('せんだい');
    expect(longVowelMarks('おおさか')).toBe('おーさか');
  });
  it('scripts', () => {
    expect(formatReading('ふなばし', { script: 'katakana', longVowelMark: false })).toBe('フナバシ');
    expect(formatReading('とうきょう', { script: 'katakana', longVowelMark: true })).toBe('トーキョー');
    expect(toRomaji('とうきょう', true)).toBe('tōkyō');
    expect(toRomaji('ほっかいどう', false)).toBe('hokkaidou');
    expect(toRomaji('しんおおさか', false)).toBe("shin'oosaka");
  });
});
