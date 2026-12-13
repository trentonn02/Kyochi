// Shared profiles in the cloud (Firestore): publish / withdraw one's own, read someone else's by code.
// Loaded on demand (it pulls in the Firebase SDK). Layout and rules: see profile.ts and firestore.rules.
import { deleteDoc, doc, getDoc, getDocFromServer, setDoc, type Firestore } from 'firebase/firestore';
import { fb } from '../sync/firebase';
import { getAllLogs, getSnapshots } from '../storage/store';
import { loadStudyTime } from '../stats/studyTime';
import { localDate } from '../srs/progress';
import { travelStore } from '../travel/travel';
import type { Settings } from '../settings/settings';
import type { ProgressStore } from '../srs/progress';
import { loadDB } from '../data/db';
import { advanceMilestones, currentMilestones } from './milestones';
import {
  cleanName,
  packCard,
  packTravel,
  recentDays,
  SHARE_DAYS,
  snapsForShare,
  type ProfileCard,
  type ProgressShare,
  type TravelShare,
} from './profile';

/** what this device last published, per account (so unchanged data isn't uploaded again) */
interface Published {
  code: string;
  card: string; // JSON of the public card (without its time)
  progress: string; // JSON uploaded ('' = not shared)
  travel: string;
}
const lsKey = (uid: string) => `kyouchi.profile.published.${uid}`;
function readPublished(uid: string): Published | null {
  try {
    return JSON.parse(localStorage.getItem(lsKey(uid)) ?? 'null');
  } catch {
    return null;
  }
}
function writePublished(uid: string, p: Published | null) {
  try {
    if (p) localStorage.setItem(lsKey(uid), JSON.stringify(p));
    else localStorage.removeItem(lsKey(uid));
  } catch {
    /* ignore */
  }
}

const cardRef = (fs: Firestore, code: string) => doc(fs, 'profiles', code);
const dataRef = (fs: Firestore, code: string, part: 'progress' | 'travel') => doc(fs, 'profiles', code, 'data', part);

/** Firestore keeps a document under 1 MiB; leave room for the envelope */
const MAX_JSON = 900_000;

/** The milestones part of a published progress JSON (null if none or unreadable). */
function milestonesOf(json: string | null | undefined): Pick<ProgressShare, 'ms' | 'ev'> | null {
  if (!json) return null;
  try {
    const p = JSON.parse(json) as ProgressShare;
    return p.ms ? { ms: p.ms, ev: p.ev ?? [] } : null;
  } catch {
    return null;
  }
}
/** a published progress JSON without its milestones, to tell whether anything else changed */
const withoutMilestones = (json: string) => {
  try {
    const { ms: _m, ev: _e, ...rest } = JSON.parse(json) as ProgressShare;
    return JSON.stringify(rest);
  } catch {
    return '';
  }
};

async function progressPayload(progress: ProgressStore, settings: Settings, code: string, prevJson: string): Promise<string> {
  const cards: ProgressShare['cards'] = {};
  for (const c of progress.all()) if (c.reps > 0) cards[c.id] = packCard(c);
  const from = localDate(Date.now() - SHARE_DAYS * 86_400_000);
  const days: ProgressShare['days'] = {};
  for (const l of await getAllLogs()) {
    const d = localDate(l.ts);
    if (d < from) continue;
    const p = l.unit.slice(0, 2);
    const byPref = (days[d] ??= {});
    const e = (byPref[p] ??= [0, 0]);
    e[0]++;
    if (l.correct) e[1]++;
  }
  const share: ProgressShare = {
    v: 1,
    cards,
    days,
    time: recentDays(await loadStudyTime(), from),
    snaps: snapsForShare(await getSnapshots()),
    activePrefs: settings.activePrefs,
  };
  // friend feed: compare with what was published last — the server's copy whenever something changed (another device
  // may have published since, with events this one doesn't know about); this device's copy otherwise
  const cur = currentMilestones(await loadDB(), settings, progress);
  let prev = milestonesOf(prevJson);
  if (!prev || withoutMilestones(prevJson) !== JSON.stringify(share) || advanceMilestones(prev, cur).added > 0) {
    try {
      const snap = await getDocFromServer(dataRef(fb().fs, code, 'progress'));
      prev = snap.exists() ? milestonesOf(String(snap.data().data)) : null;
    } catch {
      /* offline or not shared yet: this device's copy */
    }
  }
  const { ms, ev } = advanceMilestones(prev, cur);
  share.ms = ms;
  share.ev = ev;
  let json = JSON.stringify(share);
  // very long histories: keep the most recent months only
  if (json.length > MAX_JSON) {
    const short = localDate(Date.now() - 120 * 86_400_000);
    json = JSON.stringify({ ...share, days: recentDays(days, short), time: recentDays(share.time, short) });
  }
  return json;
}

function travelPayload(settings: Settings): Promise<string> {
  const t = travelStore();
  return t.load().then(() => JSON.stringify(packTravel(t.status, settings.travelColors) satisfies TravelShare));
}

/**
 * Bring the published profile in line with the settings (called after each sync): publish or update what is
 * shared, delete what no longer is, and remove an old code's profile when the code changed.
 */
export async function publishProfile(uid: string, settings: Settings, progress: ProgressStore): Promise<void> {
  const { fs } = fb();
  const before = readPublished(uid);
  const code = settings.shareProfile ? settings.profileCode : '';

  // sharing switched off, or a new code: take down what was published before
  if (before && before.code !== code) {
    await Promise.all([deleteDoc(dataRef(fs, before.code, 'progress')), deleteDoc(dataRef(fs, before.code, 'travel'))]).catch(() => {});
    await deleteDoc(cardRef(fs, before.code)).catch(() => {});
    writePublished(uid, null);
  }
  if (!code) return;

  const prev = before && before.code === code ? before : { code, card: '', progress: '', travel: '' };
  const card = { uid, name: cleanName(settings.profileName), progress: settings.shareProgress, travel: settings.shareTravel };
  const cardJson = JSON.stringify(card);
  const progressJson = settings.shareProgress ? await progressPayload(progress, settings, code, prev.progress) : '';
  const travelJson = settings.shareTravel ? await travelPayload(settings) : '';
  if (cardJson === prev.card && progressJson === prev.progress && travelJson === prev.travel) return;

  const now = Date.now();
  // the card first: the data documents may only be written by the card's owner (security rules read it)
  await setDoc(cardRef(fs, code), { ...card, updatedAt: now });
  for (const [part, json, old] of [['progress', progressJson, prev.progress], ['travel', travelJson, prev.travel]] as const) {
    if (prev.card && json === old) continue;
    if (json) await setDoc(dataRef(fs, code, part), { uid, data: json, updatedAt: now });
    else await deleteDoc(dataRef(fs, code, part)).catch(() => {});
  }
  writePublished(uid, { code, card: cardJson, progress: progressJson, travel: travelJson });
}

export interface FetchedProfile {
  card: ProfileCard;
  progress: ProgressShare | null;
  travel: TravelShare | null;
}

/** Someone's shared profile by code, or null if there is none (never published, or sharing switched off). */
export async function fetchProfile(code: string): Promise<FetchedProfile | null> {
  const { fs } = fb();
  const read = navigator.onLine ? getDocFromServer : getDoc;
  const c = await read(cardRef(fs, code));
  if (!c.exists()) return null;
  const d = c.data();
  const card: ProfileCard = { code, name: String(d.name ?? ''), progress: d.progress === true, travel: d.travel === true, updatedAt: Number(d.updatedAt) || 0 };
  const part = async <T,>(p: 'progress' | 'travel'): Promise<T | null> => {
    try {
      const s = await read(dataRef(fs, code, p));
      return s.exists() ? (JSON.parse(String(s.data().data)) as T) : null;
    } catch {
      return null; // not shared (the rules refuse to read it)
    }
  };
  const [progress, travel] = await Promise.all([card.progress ? part<ProgressShare>('progress') : null, card.travel ? part<TravelShare>('travel') : null]);
  return { card, progress, travel };
}
