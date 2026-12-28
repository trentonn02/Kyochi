// The prefecture currently on screen in a study session, shown centered in the top bar. Set by the session,
// read by the nav (they live in different parts of the tree).
import { useSyncExternalStore, type ReactNode } from 'react';

export interface StudyIndicator {
  pref: string;
  random: boolean;
  /** extra practice after the day's reviews: share (0–1) of this prefecture's daily progress cap already reached */
  cap?: number;
  /** world mode: the continent's name instead of a prefecture's, and its own explanation of the percentage */
  name?: string;
  capNote?: string;
  /** world mode: its own settings menu behind the random study cog */
  menu?: ReactNode;
}

let current: StudyIndicator | null = null;
const subs = new Set<() => void>();

export function setStudyIndicator(v: StudyIndicator | null) {
  if (current?.pref === v?.pref && current?.random === v?.random && current?.cap === v?.cap && current?.name === v?.name && current?.menu === v?.menu) return;
  current = v;
  subs.forEach((f) => f());
}

export function useStudyIndicator(): StudyIndicator | null {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => current
  );
}
