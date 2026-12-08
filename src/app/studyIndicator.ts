// The prefecture currently on screen in a study session, shown centered in the top bar. Set by the session,
// read by the nav (they live in different parts of the tree).
import { useSyncExternalStore } from 'react';

export interface StudyIndicator {
  pref: string;
  random: boolean;
  /** extra practice after the day's reviews: share (0–1) of this prefecture's daily progress cap already reached */
  cap?: number;
}

let current: StudyIndicator | null = null;
const subs = new Set<() => void>();

export function setStudyIndicator(v: StudyIndicator | null) {
  if (current?.pref === v?.pref && current?.random === v?.random && current?.cap === v?.cap) return;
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
