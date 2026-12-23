import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { navigate, useApp, useT, useProgressVersion } from '../app/context';
import type { Scope, Unit } from '../data/types';
import { scopeKey } from '../data/types';
import { loadNational, loadPrefGeometry, loadPrefsGeometry, type UnitGeometry } from '../data/geometry';
import { Planner, dailyCapProgress, mapPrefsFor, type QuizItem, type RandomFormat } from '../quiz/planner';
import { Course, type QuizSource } from '../quiz/course';
import { AtlasMap, type Highlight } from '../components/AtlasMap';
import { PlaceName, EnName } from '../components/PlaceName';
import { kindLabel, suffixWord } from '../components/labels';
import { gradeAnswer, DEFAULT_OPTIONS } from '../srs/scheduler';
import { factTitle, renderFact, type Fact } from '../facts/facts';
import { ScopePicker } from '../components/ScopePicker';
import { TypedAnswer, useTypedAnswer } from '../components/TypedAnswer';
import { PlaceNotes } from '../components/PlaceNotes';
import { islandGroupOf } from '../geo/islands';
import { addStudyTime, flushStudyTime } from '../stats/studyTime';
import { play } from '../sound/sound';
import { WorldSwitch } from '../world/entry';
import { ReviewLimits } from '../components/ReviewLimits';
import { SrsGuide } from '../components/SrsGuide';
import { SIDE_WIDTH_RANGE, reviewFor } from '../settings/settings';
import { Heatmap } from '../components/Heatmap';
import { dueByDay, firstReviewDay, reviewsByDay } from '../stats/stats';
import { setStudyIndicator } from '../app/studyIndicator';
import { isTouch, usePhone } from '../app/install';
import { onKeyboard } from '../app/keyboard';
import { nextDayStart } from '../srs/day';
import { metalTier } from '../srs/tiers';
import type { ReviewLog } from '../srs/types';

export function parseScope(s: string | undefined): Scope | null {
  if (!s) return null;
  if (s === 'japan') return { type: 'japan' };
  const [t, id] = s.split(':');
  if (t === 'region' && id) return { type: 'region', id };
  if (t === 'pref' && /^\d\d$/.test(id ?? '')) return { type: 'pref', code: id };
  return null;
}

export function StudyView({ scopeParam, active = true }: { scopeParam?: string; active?: boolean }) {
  const { settings, db } = useApp();
  const initial = parseScope(scopeParam) ?? settings.defaultScope;
  const [scope, setScope] = useState<Scope>(initial);
  // no area chosen (no scope in the link): study every "actively studying" prefecture, one after another
  const [allMode, setAllMode] = useState(() => !parseScope(scopeParam));
  const activeList = useMemo(() => settings.activePrefs.filter((c) => db.pref(c)), [settings.activePrefs, db]);
  const all = allMode && activeList.length > 0;
  // null = lobby; 'scope' = the chosen area; 'all' = every active prefecture; 'random' = random questions from every studied place in Japan
  const [running, setRunning] = useState<null | 'scope' | 'all' | 'random'>(null);
  const [runPrefs, setRunPrefs] = useState<string[]>([]);
  useEffect(() => {
    const p = parseScope(scopeParam);
    if (p) {
      setScope(p);
      setAllMode(false);
    } else setAllMode(true); // no area in the link ('active' or none): all active prefectures
  }, [scopeParam]);
  const choose = (sc: Scope | null) => {
    if (sc) setScope(sc);
    setAllMode(!sc);
    history.replaceState(null, '', `#/study/${sc ? scopeKey(sc) : 'active'}`);
  };
  if (!running)
    return (
      <StudyLobby
        scope={scope}
        all={all}
        activeList={activeList}
        choose={choose}
        onStart={() => {
          setRunPrefs(activeList);
          setRunning(all ? 'all' : 'scope');
        }}
        onRandom={() => setRunning('random')}
      />
    );
  return <Session scope={running === 'random' ? JAPAN : scope} random={running === 'random'} prefs={running === 'all' ? runPrefs : undefined} active={active} onExit={() => setRunning(null)} />;
}

const JAPAN: Scope = { type: 'japan' };

// ------------------------------------------------------------------ lobby
function StudyLobby({ scope, all, activeList, choose, onStart, onRandom }: { scope: Scope; all: boolean; activeList: string[]; choose: (s: Scope | null) => void; onStart: () => void; onRandom: () => void }) {
  const { db, progress, settings, facts } = useApp();
  const t = useT();
  const version = useProgressVersion();
  const planner: QuizSource = useMemo(
    () => (all ? new Course(activeList.map((code) => new Planner(db, { type: 'pref', code }, settings, progress, Date.now(), facts.order))) : new Planner(db, scope, settings, progress, Date.now(), facts.order)),
    [db, scope, settings, progress, facts, all, activeList]
  );
  // random study: every place studied at least once, anywhere in Japan
  const randomPlaces = useMemo(() => new Planner(db, JAPAN, settings, progress, 1, facts.order).studied(), [db, settings, progress, facts, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const randomCount = randomPlaces.filter((u) => !settings.randomOff.includes(u.pref)).length || randomPlaces.length;
  // study calendar for the chosen area: answers so far, and reviews scheduled for the coming weeks
  const [logs, setLogs] = useState<ReviewLog[]>([]);
  useEffect(() => {
    let alive = true;
    progress.logs().then((l) => alive && setLogs(l));
    return () => {
      alive = false;
    };
  }, [progress, version]);
  const unitSet = useMemo(() => new Set(planner.units.map((u) => u.code)), [planner]);
  const heat = useMemo(() => reviewsByDay(logs, unitSet), [logs, unitSet]);
  // the calendar's range follows the first answer anywhere, whichever prefecture's numbers are shown
  const firstDay = useMemo(() => firstReviewDay(logs), [logs]);
  const due = useMemo(() => dueByDay(planner.units, progress), [planner, progress, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const ja = settings.lang === 'ja';
  const areaName = all ? t('activePrefs') : scope.type === 'pref' ? (ja ? db.pref(scope.code)!.name : db.pref(scope.code)!.en) : scope.type === 'region' ? (ja ? db.region(scope.id)!.name : db.region(scope.id)!.en) : ja ? '全国' : 'All of Japan';
  const s = planner.summary();
  const mastery = planner.units.length ? planner.units.reduce((a, u) => a + progress.level(u.code), 0) / (planner.units.length * 5) : 0;
  return (
    <div className="study-lobby enter">
      <div className="lobby-inner">
        <h1 className="lobby-title">{t('scope')}</h1>
        <div className="scope-picker">
          <ScopePicker scope={scope} onChange={choose} all={activeList.length ? { on: all, label: t('scopeActive'), onPick: () => choose(null) } : undefined} />
          <WorldSwitch />
        </div>
        <div className="lobby-stats">
          {/* Anki-style: only what is left for today */}
          <Stat n={s.newLeft} label={t('newToday')} />
          <Stat n={s.learning} label={t('learning')} />
          <Stat n={s.due} label={t('dueNow')} accent sub={<ResetCountdown />} />
        </div>
        <div className="lobby-bar" title={`${Math.round(mastery * 100)}%`}>
          <span style={{ width: `${mastery * 100}%` }} />
        </div>
        <div className="lobby-limits">
          <ReviewLimits pref={!all && scope.type === 'pref' ? scope.code : null} />
        </div>
        <div className="lobby-actions">
          {s.total === 0 ? (
            <p className="muted">{t('emptyScope')}</p>
          ) : (
            <button className="btn primary big" onClick={onStart}>
              {t('start')}
            </button>
          )}
          <button className="btn big random-btn" onClick={onRandom} disabled={randomCount === 0} title={randomCount ? t('randomStudyNote', { n: randomCount }) : t('randomEmpty')}>
            <span aria-hidden>⤨</span> {t('randomStudy')}
          </button>
        </div>
        {/* clicking the selected prefecture again goes back to studying all of them */}
        <ActivePrefs selected={!all && scope.type === 'pref' ? scope.code : null} onPick={(code) => choose(!all && scope.type === 'pref' && scope.code === code ? null : { type: 'pref', code })} />
        <section className="lobby-heatmap">
          <div className="label-small">
            {t('heatmap')} · {areaName}
          </div>
          <Heatmap counts={heat} due={due} since={firstDay} center />
        </section>
      </div>
    </div>
  );
}

/** Prefectures marked as "actively studying" (Progress screen), each with its reviews due now. Click = study it. */
/** from this many active prefectures on, the boxes get smaller (and smaller again from DENSE_2) */
const DENSE_1 = 9, DENSE_2 = 18;

/** Prefectures marked as "actively studying" (Progress screen), grouped by region, each with its reviews due now. Click = study it. */
function ActivePrefs({ selected, onPick }: { selected: string | null; onPick: (code: string) => void }) {
  const { db, progress, settings, facts } = useApp();
  const t = useT();
  const version = useProgressVersion();
  const rows = useMemo(
    () =>
      settings.activePrefs
        .filter((c) => db.pref(c))
        .map((code) => {
          const pl = new Planner(db, { type: 'pref', code }, settings, progress, 1, facts.order);
          const s = pl.summary();
          const mastery = pl.units.length ? pl.units.reduce((a, u) => a + progress.level(u.code), 0) / (pl.units.length * 5) : 0;
          return { code, due: s.due, learning: s.learning, fresh: s.fresh, maxed: pl.dailyLimitReached(), mastery };
        }),
    [db, progress, settings, facts, version] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const ja = settings.lang === 'ja';
  // regions in their usual north → south order; within each, the most complete prefectures first (ties: code order)
  const groups = db.regions
    .map((r) => ({ r, rows: rows.filter((x) => db.regionOfPref(x.code).id === r.id).sort((a, b) => b.mastery - a.mastery || a.code.localeCompare(b.code)) }))
    .filter((g) => g.rows.length);
  const density = rows.length >= DENSE_2 ? 'dense-2' : rows.length >= DENSE_1 ? 'dense-1' : '';
  return (
    <section className={`active-prefs ${density}`}>
      <div className="label-small">{t('activePrefs')}</div>
      {rows.length === 0 ? (
        <p className="muted small">{t('activeNone')}</p>
      ) : (
        groups.map(({ r, rows: rs }) => (
          <div className="ap-region" key={r.id}>
            <div className="ap-region-name">{ja ? r.name : r.en}</div>
            <ul>
              {rs.map((x) => {
                const p = db.pref(x.code)!;
                const tier = metalTier(x.mastery);
                const pct = Math.round(x.mastery * 100);
                return (
                  <li key={x.code}>
                    <button className={`active-pref ${tier ? 'metal ' + tier : ''} ${selected === x.code ? 'on' : ''}`} onClick={() => onPick(x.code)} title={`${ja ? p.name : p.en} · ${pct}%`}>
                      <span className="ap-name">{ja ? p.name : p.en}</span>
                      <span className={`ap-due ${x.due ? 'has' : ''}`}>{t('activeDue', { n: x.due })}</span>
                      {x.fresh > 0 && <span className="ap-new">{t('activeNew', { n: x.fresh })}</span>}
                      {x.maxed && (
                        <span className="ap-maxed" title={t('dailyLimit')} aria-label={t('dailyLimit')}>
                          ★
                        </span>
                      )}
                      <span className="ap-meter" aria-hidden>
                        <span style={{ width: `${pct}%` }} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}
function Stat({ n, label, accent, sub }: { n: number; label: string; accent?: boolean; sub?: React.ReactNode }) {
  return (
    <div className={`stat ${accent ? 'accent' : ''}`}>
      <div className="stat-n">{n.toLocaleString()}</div>
      <div className="stat-l">
        {label}
        {sub}
      </div>
    </div>
  );
}

/** "(updates in 5 hours)": time until the next study day starts (daily limits reset), refreshed every minute. */
function ResetCountdown() {
  const t = useT();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const at = nextDayStart(now);
  const min = Math.max(1, Math.round((at - now) / 60_000));
  const when = min < 60 ? t('inMinutes', { n: min }) : t('inHours', { n: Math.floor(min / 60) });
  const time = new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return (
    <span className="stat-sub" title={t('resetAtTitle', { t: time })}>
      {t('resetIn', { when })}
    </span>
  );
}

// ------------------------------------------------------------------ floating card (experimental layout)
type Box = { x: number; y: number; w: number; h: number };
const MIN_W = 300, MIN_H = 220;

/**
 * Drag (by the card's top) and resize (by its corner) for the floating study card. The live box is local state
 * while dragging; it is saved to settings on release, so it is remembered. Double-clicking the top resets it.
 */
function useFloatCard(enabled: boolean) {
  const { settings, setSettings } = useApp();
  const hostRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const [box, setBox] = useState<Box | null>(settings.floatBox);
  useEffect(() => setBox(settings.floatBox), [settings.floatBox]);
  const latest = useRef(settings);
  latest.current = settings;

  const clamp = useCallback((b: Box): Box => {
    const host = hostRef.current;
    if (!host) return b;
    const W = host.clientWidth, H = host.clientHeight;
    const w = Math.min(Math.max(MIN_W, b.w), W - 16), h = Math.min(Math.max(MIN_H, b.h), H - 16);
    return { w, h, x: Math.min(Math.max(8, b.x), W - w - 8), y: Math.min(Math.max(8, b.y), H - h - 8) };
  }, []);
  // keep the card on screen when the window shrinks
  useEffect(() => {
    if (!enabled) return;
    const on = () => setBox((b) => (b ? clamp(b) : b));
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [enabled, clamp]);

  const start = (mode: 'move' | 'resize') => (e: React.PointerEvent) => {
    if (!enabled || e.button !== 0) return;
    if (mode === 'move' && (e.target as HTMLElement).closest('button, a, input, textarea, select')) return;
    const host = hostRef.current, panel = panelRef.current;
    if (!host || !panel) return;
    e.preventDefault();
    const hr = host.getBoundingClientRect(), pr = panel.getBoundingClientRect();
    const from: Box = { x: pr.left - hr.left, y: pr.top - hr.top, w: pr.width, h: pr.height };
    const px = e.clientX, py = e.clientY;
    let cur = from;
    document.body.classList.add(mode === 'move' ? 'dragging-card' : 'resizing-card');
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - px, dy = ev.clientY - py;
      cur = clamp(mode === 'move' ? { ...from, x: from.x + dx, y: from.y + dy } : { ...from, w: from.w + dx, h: from.h + dy });
      setBox(cur);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      document.body.classList.remove('dragging-card', 'resizing-card');
      if (cur !== from) setSettings({ ...latest.current, floatBox: cur });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const reset = () => setSettings({ ...latest.current, floatBox: null });
  const style: React.CSSProperties | undefined = enabled && box ? { left: box.x, top: box.y, width: box.w, height: box.h, right: 'auto', maxHeight: 'none' } : undefined;
  return { hostRef, panelRef, custom: enabled && !!box, style, onMove: start('move'), onResize: start('resize'), reset };
}

// ------------------------------------------------------------------ session
/** fallback: a typed name question that was missed (or given up) continues as multiple choice; `typed` = what was entered */
type Phase = { item: QuizItem; shownAt: number; fallback?: { typed: string }; answer?: { picked: string | null; correct: boolean; fact: Fact | null; typed?: string; viaOptions?: boolean } };
type PickExtra = { typed?: string; secondAttempt?: boolean; viaOptions?: boolean };
const dirOf = (item: QuizItem): 'locate' | 'recognize' => (item.kind === 'locate' ? 'locate' : 'recognize');

function Session({ scope: chosenScope, random = false, prefs, active, onExit }: { scope: Scope; random?: boolean; prefs?: string[]; active: boolean; onExit: () => void }) {
  const { db, progress, settings, facts } = useApp();
  const t = useT();
  // `prefs`: every active prefecture, one after another (most reviews due first); otherwise the chosen scope
  const planner: QuizSource = useMemo(
    () =>
      prefs ? new Course(prefs.map((code) => new Planner(db, { type: 'pref', code }, settings, progress, Date.now(), facts.order))) : new Planner(db, chosenScope, settings, progress, Date.now(), facts.order),
    [db, chosenScope] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [phase, setPhase] = useState<Phase | null>(null);
  const [done, setDone] = useState(false);
  const [practice, setPractice] = useState(false);
  const [count, setCount] = useState({ answered: 0, correct: 0 });
  // 'daily progression limit reached' popup: shown once per session, the moment nothing in scope can improve any
  // more today (not if the session already started that way, and not again after Continue → a mistake → limit again)
  const [limit, setLimit] = useState(false);
  const [guide, setGuide] = useState(false);
  const closeGuide = useCallback(() => setGuide(false), []);
  const limitShown = useRef<boolean | null>(null);
  if (limitShown.current === null) limitShown.current = planner.dailyLimitReached();
  const [geo, setGeo] = useState<{ prefs: string[]; g: UnitGeometry } | null>(null);
  const busy = useRef(false);
  const card = useFloatCard(settings.studyFloat);
  // phones: compact panel, the result replaces the answer controls, one answer box that keeps the keyboard up
  const phone = usePhone();

  // Random study picks the NEXT question while the current one is on screen and loads that prefecture's map in
  // the background, so moving to another prefecture doesn't wait for its (large) border data.
  const queued = useRef<QuizItem | null>(null);
  // Random study (settings in the cog menu at the top): questions from every prefecture that hasn't been switched
  // off, a set number in a row from one prefecture before moving to another; shown on the whole map of Japan (the
  // view moving to each question's prefecture) or on each question's own prefecture map.
  const randomPool = useMemo(() => new Set(db.prefectures.map((p) => p.code).filter((c) => !settings.randomOff.includes(c))), [db, settings.randomOff]);
  const combined = random && settings.randomLayout === 'combined';
  const perPref = settings.randomPerPref;
  const formatsOff = useMemo(() => new Set(settings.randomFormatsOff as RandomFormat[]), [settings.randomFormatsOff]);
  const rule = `${combined}|${perPref}|${settings.randomOff.join()}|${settings.randomFormatsOff.join()}`;
  /** questions in a row from the prefecture on screen (and the count before the current question, for undo) */
  const streak = useRef<{ pref: string; n: number } | null>(null);
  const streakBefore = useRef<{ pref: string; n: number } | null>(null);
  /** the rule the queued question was picked under: picked again if the layout or count changes meanwhile */
  const queuedRule = useRef('');
  const pickRandom = useCallback(() => {
    const now = Date.now();
    const s = streak.current;
    const turn = s ? (s.n < perPref ? { stay: s.pref } : { leave: s.pref }) : {};
    // (every studied prefecture switched off, e.g. from another device: then any studied prefecture; and if the
    // formats left on have nothing to ask at all, any format rather than an empty session)
    return (
      planner.randomNext(now, { only: randomPool, formatsOff, ...turn }) ??
      planner.randomNext(now, { formatsOff, ...turn }) ??
      planner.randomNext(now, { only: randomPool, ...turn }) ??
      planner.randomNext(now, turn)
    );
  }, [planner, randomPool, formatsOff, perPref]);
  const queueNext = useCallback(() => {
    if (!random) return;
    const nx = pickRandom();
    queued.current = nx;
    queuedRule.current = rule;
    if (nx && !combined) {
      const pref = db.unit(nx.unit)!.pref;
      const idle = (window as any).requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 200));
      idle(() => void loadPrefGeometry(db, pref));
    }
  }, [random, pickRandom, rule, combined, db]);
  const advance = useCallback(
    (practiceAhead = practice) => {
      if (!limitShown.current && planner.dailyLimitReached(Date.now())) {
        limitShown.current = true;
        setLimit(true);
        return;
      }
      let item: QuizItem | null;
      if (random) {
        item = queued.current && queuedRule.current === rule ? queued.current : pickRandom();
        queued.current = null;
        if (item) {
          const pf = db.unit(item.unit)!.pref;
          streakBefore.current = streak.current;
          streak.current = streak.current?.pref === pf ? { pref: pf, n: streak.current.n + 1 } : { pref: pf, n: 1 };
        }
      } else item = planner.next(Date.now(), { practiceAhead });
      if (!item) {
        setDone(true);
        setPhase(null);
        return;
      }
      if (item.kind === 'intro') {
        void progress.ensureCard(item.unit, 'recognize');
        play('reveal');
      }
      setPhase({ item, shownAt: Date.now() });
      queueNext();
    },
    [planner, progress, practice, random, queueNext, pickRandom, rule, db]
  );
  useEffect(() => advance(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  const unit = phase ? db.unit(phase.item.unit)! : null;
  // studying all active prefectures: each question belongs to (and is recorded under) its own prefecture
  const prefScope = useMemo<Scope | null>(() => (prefs && unit ? { type: 'pref', code: unit.pref } : null), [prefs, unit?.pref]); // eslint-disable-line react-hooks/exhaustive-deps
  const scope = prefScope ?? chosenScope;
  // random study shows each question's own prefecture
  const allPrefs = useMemo(() => db.prefectures.map((p) => p.code), [db]);
  const mapPrefs = unit ? (random ? (combined ? allPrefs : [unit.pref]) : mapPrefsFor(db, scope, unit)) : null;
  const mapKey = mapPrefs?.join(',');
  useEffect(() => {
    if (!mapPrefs) return;
    if (geo && geo.prefs.join(',') === mapKey) return;
    let alive = true;
    // the whole of Japan (random study's map of Japan): the national map; otherwise the detailed prefecture maps
    (mapPrefs.length === allPrefs.length ? loadNational(db) : loadPrefsGeometry(db, mapPrefs)).then((g) => alive && setGeo({ prefs: mapPrefs, g }));
    return () => {
      alive = false;
    };
  }, [mapKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = useCallback(
    async (picked: string | null, extra: PickExtra = {}) => {
      if (!phase || phase.answer || busy.current) return;
      const item = phase.item;
      if (item.kind === 'intro') return;
      busy.current = true;
      const target = db.unit(item.unit)!;
      const correct = picked != null && (picked === target.code || (target.kind === 'designated-city' && db.unit(picked)?.parent === target.code));
      const dir = item.kind === 'locate' ? 'locate' : 'recognize';
      // a guided map question, or a name that was only found among the
      // options after a missed typed answer, counts as 'Hard' at best (no lapse: the place keeps its level)
      const grade = gradeAnswer(correct, { hinted: (item.kind === 'locate' && item.guided) || !!extra.viaOptions });
      // (a typed answer that needed the 惜しい second try is a typo caught, not help: graded like a first-try answer)
      const levelBefore = progress.level(item.unit);
      // extra practice is real recall too, so it is recorded and scheduled like any other review
      // each prefecture can have its own retention target
      const retention = reviewFor(settings, target.pref).desiredRetention;
      await progress.answer(item.unit, dir, grade, { responseMs: Date.now() - phase.shownAt, scope: random ? 'random' : scopeKey(scope) }, { ...DEFAULT_OPTIONS, desiredRetention: retention });
      planner.noteAnswered();
      const levelAfter = progress.level(item.unit);
      play(correct ? (levelAfter > levelBefore && levelAfter >= 3 ? 'levelUp' : 'correct') : 'incorrect');
      setCount((c) => ({ answered: c.answered + 1, correct: c.correct + (correct ? 1 : 0) }));
      setPhase({ ...phase, answer: { picked, correct, fact: settings.funFacts ? facts.next(item.unit) : null, typed: extra.typed, viaOptions: extra.viaOptions } });
      busy.current = false;
    },
    [phase, db, progress, planner, facts, scope, settings, random]
  );

  // undo a wrong answer (a misclick): the card and the review log go back to how they were, and the same
  // question is asked again (a typed question that had moved on to its options stays at the options)
  const canUndo = !!phase?.answer && !phase.answer.correct && phase.item.kind !== 'intro' && progress.canUndo(phase.item.unit, dirOf(phase.item));
  // the question before this one, if it was answered wrong (Ctrl+Z on the next question still takes that answer back,
  // for when 次へ was hit instead of 取り消す)
  const prev = useRef<Phase | null>(null);
  const takeBack = useCallback(
    async (p: Phase, skipped?: QuizItem) => {
      if (!p.answer || p.answer.correct || p.item.kind === 'intro' || busy.current) return;
      if (!progress.canUndo(p.item.unit, dirOf(p.item))) return;
      busy.current = true;
      try {
        if (!(await progress.undoLast())) return;
        planner.noteUndone();
        setCount((c) => ({ answered: Math.max(0, c.answered - 1), correct: c.correct }));
        play('tap');
        prev.current = null;
        // random study: the question that was skipped over comes next again
        if (skipped && random) {
          queued.current = skipped;
          queuedRule.current = rule;
          streak.current = streakBefore.current; // as it was while this question was on screen
        }
        setPhase({ item: p.item, shownAt: Date.now(), fallback: p.fallback });
      } finally {
        busy.current = false;
      }
    },
    [progress, planner, random, rule]
  );
  const undo = useCallback(async () => {
    if (phase) await takeBack(phase);
  }, [phase, takeBack]);
  // a missed typed answer that moved on to the options: back to typing (nothing was recorded yet)
  const canUndoFallback = !!phase?.fallback && !phase.answer;
  const undoFallback = useCallback(() => {
    if (!phase?.fallback || phase.answer) return;
    play('tap');
    setPhase({ item: phase.item, shownAt: Date.now() });
  }, [phase]);
  const canGoBack = !!phase && !phase.answer && !phase.fallback && !!prev.current?.answer && progress.canUndo(prev.current.item.unit, dirOf(prev.current.item));
  // a missed typed answer (or 分からない on a typed question): the question continues as multiple choice
  const toFallback = useCallback(
    (typed: string) => {
      if (!phase || phase.answer) return;
      play('incorrect'); // sounds like any wrong answer
      setPhase({ ...phase, fallback: { typed } });
    },
    [phase]
  );

  const next = useCallback(() => {
    if (!phase) return;
    prev.current = phase.answer && !phase.answer.correct ? phase : null;
    if (phase.item.kind === 'intro') {
      // the introduction is immediately followed by a recognition question for the same unit
      setPhase({ item: { kind: 'recognize', unit: phase.item.unit, options: planner.options(phase.item.unit), firstTime: true, typed: false }, shownAt: Date.now() });
      return;
    }
    // Anki-style: no fixed session length — keep going until nothing is left for today
    advance();
  }, [phase, planner, advance]);

  useEffect(() => {
    if (done && count.answered > 0) play('complete');
  }, [done]); // eslint-disable-line react-hooks/exhaustive-deps
  // each new question starts at the top of the panel (not where the last answer's notes were scrolled to)
  useLayoutEffect(() => {
    const p = card.panelRef.current;
    if (p) p.scrollTop = 0;
  }, [phase?.item, phase?.shownAt]); // eslint-disable-line react-hooks/exhaustive-deps
  // phones (stacked layout): the panel is as tall as the question. Remember that height, so revealing the answer
  // keeps the panel about the same size (CSS: at least that, or 45%) instead of squeezing the map that shows it
  const preH = useRef(0);
  useLayoutEffect(() => {
    const p = card.panelRef.current;
    if (!p) return;
    if (!phase?.answer) preH.current = p.offsetHeight;
    else p.style.setProperty('--pre-h', `${preH.current}px`);
  });

  // time spent in the review screen, attributed to the current question's prefecture. Counts only while the
  // session is on screen, the window is visible and focused, and there was input in the last 2 minutes.
  const timePref = unit?.pref ?? null;
  // the prefecture on screen, shown centered in the top bar
  // extra practice (the day's reviews in this prefecture are done): how much of its daily progress cap is reached
  const capUnits = useMemo(() => (timePref ? planner.units.filter((u) => u.pref === timePref) : []), [planner, timePref]);
  const cap = practice && !random && timePref ? dailyCapProgress(capUnits, progress) : undefined;
  useEffect(() => {
    setStudyIndicator(active && timePref ? { pref: timePref, random, cap } : null);
  }, [active, timePref, random, cap]);
  useEffect(() => () => setStudyIndicator(null), []);
  useEffect(() => {
    if (!active || !timePref) return;
    let last = Date.now();
    let lastInput = Date.now();
    const onInput = () => (lastInput = Date.now());
    const tick = () => {
      const now = Date.now();
      const counting = document.visibilityState === 'visible' && document.hasFocus() && now - lastInput < 120_000;
      if (counting) addStudyTime(timePref, Math.min(now - last, 5_000), now);
      last = now;
    };
    const id = window.setInterval(tick, 1_000);
    const evs = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;
    evs.forEach((e) => window.addEventListener(e, onInput, { passive: true }));
    const onHide = () => document.visibilityState === 'hidden' && void flushStudyTime();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      tick();
      clearInterval(id);
      evs.forEach((e) => window.removeEventListener(e, onInput));
      document.removeEventListener('visibilitychange', onHide);
      void flushStudyTime();
    };
  }, [active, timePref]);

  // keyboard: 1-4 to answer, Enter/Space to continue, Ctrl+Z to undo a wrong answer
  useEffect(() => {
    if (!active) return; // session kept alive in the background while Settings is open
    const on = (e: KeyboardEvent) => {
      if (!phase || limit) return;
      const tg = e.target as HTMLElement;
      // (checked before the focus rule below: after answering, the 次へ button has the focus; a note being typed
      // keeps its own Ctrl+Z)
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
        // (an empty answer box has nothing of its own to undo: there it goes back to the previous question)
        const editing = tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable);
        if (editing && !(canGoBack && tg.tagName === 'INPUT' && !(tg as HTMLInputElement).value)) return;
        if (canUndo) void undo();
        else if (canUndoFallback) undoFallback();
        else if (canGoBack && prev.current) void takeBack(prev.current, phase.item);
        else return;
        e.preventDefault();
        return;
      }
      // focused controls handle their own keys (prevents a double 'next' and typing digits into the answer box)
      if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'BUTTON' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT')) return;
      if ((e.key === 'Enter' || e.key === ' ') && (phase.answer || phase.item.kind === 'intro')) {
        e.preventDefault();
        next();
      } else if (phase.item.kind === 'recognize' && (!phase.item.typed || phase.fallback) && !phase.answer && /^[1-4]$/.test(e.key)) {
        submit(phase.item.options[Number(e.key) - 1], phase.fallback ? { typed: phase.fallback.typed, viaOptions: true } : {});
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [phase, next, submit, active, limit, canUndo, undo, canUndoFallback, undoFallback, canGoBack, takeBack]);

  if (done)
    return (
      <div className="study-lobby enter">
        <div className="lobby-inner">
          <h1 className="lobby-title">{t('sessionDone')}</h1>
          <p className="muted">{t('sessionDoneBody')}</p>
          <div className="lobby-stats">
            <Stat n={count.answered} label={t('totalReviews')} />
            <Stat n={count.correct} label={t('totalCorrect')} accent />
            <Stat n={count.answered - count.correct} label={t('totalIncorrect')} />
          </div>
          <div className="row-gap">
            <button
              className="btn primary"
              onClick={() => {
                setDone(false);
                setPractice(true);
                setCount({ answered: 0, correct: 0 });
                advance(true);
              }}
            >
              {t('practiceMore')}
            </button>
            <button className="btn" onClick={onExit}>
              {t('endSession')}
            </button>
            <button className="btn ghost" onClick={() => navigate({ name: 'stats' })}>
              {t('navStats')} →
            </button>
          </div>
        </div>
      </div>
    );
  if (!phase || !unit) return <div className="map-loading">{t('loading')}</div>;
  const left = planner.summary();

  return (
    <div
      ref={card.hostRef}
      className={`session side-${settings.studySide}${settings.studyFloat ? ' floating' : ''}${card.custom ? ' custom-box' : ''}${phase.answer ? ' answered' : ''}${phone ? ' phone' : ''}`}
      // phones: tapping a button or the map must not take the focus from the answer box (that would close the keyboard)
      // (capture: the map's zoom handler stops mousedown from bubbling)
      onMouseDownCapture={phone ? keepFocus : undefined}
    >
      <div className="session-map">
        {geo && geo.prefs.join(',') === mapKey ? (
          <QuizMap phase={phase} unit={unit} geo={geo.g} prefs={geo.prefs} prefFocus={combined && geo.prefs.length > 1} onPick={(c) => submit(c)} />
        ) : (
          <div className="map-loading">{t('loading')}</div>
        )}
      </div>
      <aside className="session-panel" ref={card.panelRef} style={card.style}>
        {settings.studyFloat && (
          <div className="float-grip" onPointerDown={card.onMove} onDoubleClick={card.reset} title={t('floatGrip')}>
            <span />
          </div>
        )}
        <div className="session-panel-body">
          <div className="session-top" onPointerDown={card.onMove} onDoubleClick={settings.studyFloat ? card.reset : undefined}>
            <button className="back-link" onClick={onExit}>
              ← {t('endSession')}
            </button>
            <UiScale />
            {practice || random ? (
              <div className="session-count">∞</div>
            ) : (
              // remaining today, like Anki: new · learning · due
              <div className="session-remaining" title={`${t('newToday')} · ${t('learning')} · ${t('dueNow')}`}>
                <span className="r-new">{left.newLeft}</span>
                <span className="r-learn">{left.learning}</span>
                <span className="r-due">{left.due}</span>
              </div>
            )}
            <button className="guide-btn" onClick={() => setGuide(true)} title={t('srsGuide')} aria-label={t('srsGuide')} aria-expanded={guide}>
              i
            </button>
          </div>
          <div className="session-progress">
            <span style={{ width: `${practice || random ? 100 : (count.answered / Math.max(1, count.answered + left.newLeft + left.learning + left.due)) * 100}%` }} />
          </div>
          <QuestionPanel phase={phase} unit={unit} scope={scope} phone={phone} onPick={submit} onNext={next} onUndo={canUndo ? () => void undo() : undefined} onUndoFallback={canUndoFallback ? undoFallback : undefined} onFallback={toFallback} />
          {phone && <PhoneKeys phase={phase} unit={unit} onPick={submit} onFallback={toFallback} onNext={next} />}
        </div>
        {settings.studyFloat && (
          <div className="float-resize" onPointerDown={card.onResize} title={t('floatResize')} aria-label={t('floatResize')}>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
              <path d="M3 11 L11 3 M7.5 3 H11 V6.5 M3 7.5 V11 H6.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        )}
      </aside>
      {guide && <SrsGuide retention={reviewFor(settings, unit.pref).desiredRetention} onClose={closeGuide} />}
      {limit && (
        <div className="limit-overlay" role="dialog" aria-modal="true" aria-label={t('dailyLimit')}>
          <div className="limit-dialog">
            <h2>
              <span className="limit-star" aria-hidden>
                ★
              </span>
              {t('dailyLimit')}
            </h2>
            <p className="muted small">{t('dailyLimitBody')}</p>
            <div className="row-gap">
              <button className="btn" onClick={onExit}>
                {t('dailyLimitExit')}
              </button>
              <button
                className="btn primary"
                autoFocus
                onClick={() => {
                  setLimit(false);
                  setPractice(true);
                  advance(true);
                }}
              >
                {t('dailyLimitContinue')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Subtle − / + buttons that scale the question panel (the same setting as Settings → panel width). */
function UiScale() {
  const { settings, setSettings } = useApp();
  const t = useT();
  const STEP = 20;
  const [lo, hi] = SIDE_WIDTH_RANGE;
  const set = (d: number) => setSettings({ ...settings, sideWidth: Math.max(lo, Math.min(hi, settings.sideWidth + d)) });
  return (
    <div className="ui-scale" role="group" aria-label={`${t('uiSmaller')} / ${t('uiBigger')}`}>
      <button onClick={() => set(-STEP)} disabled={settings.sideWidth <= lo} title={t('uiSmaller')} aria-label={t('uiSmaller')}>
        −
      </button>
      <button onClick={() => set(STEP)} disabled={settings.sideWidth >= hi} title={t('uiBigger')} aria-label={t('uiBigger')}>
        +
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ map for a question
/** `prefFocus`: a map of several prefectures that moves to each question's own prefecture (one-map random study) */
function QuizMap({ phase, unit, geo, prefs, prefFocus = false, onPick }: { phase: Phase; unit: Unit; geo: UnitGeometry; prefs: string[]; prefFocus?: boolean; onPick: (c: string | null) => void }) {
  const { db, settings } = useApp();
  const item = phase.item;
  const answered = !!phase.answer;
  const target = unit.code;

  // hits resolve to the entity granularity of the question (a designated city is answered by clicking any of its wards)
  const resolve = useCallback(
    (c: string) => {
      const u = db.unit(c);
      if (!u || u.kind === 'unassigned') return null;
      if (unit.kind === 'designated-city' && u.parent) return u.parent;
      return c;
    },
    [db, unit]
  );

  const highlights = useMemo<Highlight[]>(() => {
    if (item.kind === 'intro') return [{ code: target, kind: 'reveal' }];
    if (item.kind === 'recognize') return answered ? [{ code: target, kind: phase.answer!.correct ? 'correct' : 'reveal' }] : [{ code: target, kind: 'target' }];
    // locate
    if (!answered) return [];
    const hs: Highlight[] = [{ code: target, kind: 'correct' }];
    if (!phase.answer!.correct && phase.answer!.picked) hs.unshift({ code: phase.answer!.picked, kind: 'wrong' });
    return hs;
  }, [item, answered, phase.answer, target]);

  const hint = useMemo(() => {
    if (item.kind !== 'locate' || !item.guided) return null;
    const r = Math.max(6, Math.sqrt(unit.areaKm2) * 1.6);
    // offset the circle so the answer isn't simply its center
    let h = 0;
    for (const ch of unit.code) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const a = (h % 360) * (Math.PI / 180), d = (r * 0.45) / 111;
    return { lon: unit.label[0] + (Math.cos(a) * d) / Math.cos((unit.label[1] * Math.PI) / 180), lat: unit.label[1] + Math.sin(a) * d, rKm: r };
  }, [item, unit]);

  // a remote island (Tokyo's 伊豆諸島 / 小笠原諸島) lies outside the mainland home view: zoom out to it
  const island = useMemo(() => islandGroupOf(target), [target]);
  // was the previous question about a remote island? (then a mainland question must bring the view back home)
  const lastIslandRef = useRef<{ target: string; island: boolean }>({ target, island: !!island });
  const fromIsland = lastIslandRef.current.target !== target ? lastIslandRef.current.island : false;
  useEffect(() => {
    lastIslandRef.current = { target, island: !!island };
  }, [target, island]);
  // "what is this place called?" about an island: a ring marks which island is meant (they are tiny at the
  // zoom that shows the whole chain)
  const ring = useMemo(() => (island && item.kind === 'recognize' ? { lon: unit.label[0], lat: unit.label[1], rKm: Math.max(4, Math.sqrt(unit.areaKm2 / Math.PI) * 2.6) } : null), [island, item.kind, unit]);
  const focus = useMemo(() => {
    if (island) {
      // a locate question (and auto-zoom off) shows the mainland together with the whole island chain, so the
      // answer isn't given away; with auto-zoom, recognition and answers close in on the island itself
      const overview = { codes: [] as string[], boxes: [island.bbox], withHome: true, key: 'isl' + island.id + prefs.join(), maxZoom: 1 };
      if (!settings.reviewAutoZoom) return overview;
      if (item.kind === 'locate' && !answered) return item.guided ? { codes: [target], key: 'g' + target + phase.shownAt, maxZoom: 2.5 } : { ...overview, key: overview.key + phase.shownAt };
      if (item.kind === 'locate' && answered && phase.answer!.picked && !phase.answer!.correct) return { codes: [target, phase.answer!.picked], key: 'w' + target + phase.shownAt, maxZoom: 2.5 };
      return { codes: [target], key: 'r' + target + phase.shownAt, maxZoom: 2.5 };
    }
    // one map of several prefectures: fit the question's prefecture, moving there whenever the prefecture changes
    // (and after a remote island); auto-zoom still closes in on the place itself as usual
    if (prefFocus && (!settings.reviewAutoZoom || (item.kind === 'locate' && !answered && !item.guided))) {
      const codes = db.units.filter((u) => u.pref === unit.pref && u.kind !== 'unassigned' && !u.parent && !islandGroupOf(u.code) && !u.northern).map((u) => u.code);
      return { codes, key: 'pref' + unit.pref + (fromIsland || settings.reviewAutoZoom ? phase.shownAt : ''), maxZoom: 40 }; // (zoom relative to the whole map)
    }
    // back from a remote island to a mainland question: return to the mainland (home) view
    if (fromIsland && !(settings.reviewAutoZoom && (item.kind !== 'locate' || item.guided)))
      return { codes: [] as string[], key: 'home' + target + phase.shownAt, maxZoom: 1 };
    // auto-zoom off (default): fit the prefecture/region once and then leave the view alone between
    // questions, so the map never zooms in by itself (the key only changes when the map's area changes)
    if (!settings.reviewAutoZoom) return { codes: [] as string[], key: 'all' + prefs.join(), maxZoom: 1 };
    if (item.kind === 'locate' && !answered) {
      if (item.guided) return { codes: [target, ...unit.neighbors.filter((n) => db.unit(n)?.pref === unit.pref)], key: 'g' + target + phase.shownAt, maxZoom: 4 };
      return { codes: [] as string[], key: 'all' + prefs.join() + phase.shownAt, maxZoom: 1 };
    }
    if (item.kind === 'locate' && answered && phase.answer!.picked && !phase.answer!.correct) return { codes: [target, phase.answer!.picked], key: 'w' + target + phase.shownAt, maxZoom: 5 };
    // recognition / intro: show the unit in its surroundings
    return { codes: [target, ...unit.neighbors.filter((n) => db.unit(n)?.pref === unit.pref)], key: 'r' + target + phase.shownAt, maxZoom: 5 };
  }, [item, answered, phase, target, unit, db, prefs, settings.reviewAutoZoom, island, fromIsland, prefFocus]);

  // When a new place is introduced, and after answering, only that place is named on the map (the other
  // names would give away later questions). A designated city is drawn as its wards, so its single label
  // hangs on its first ward.
  const onlyTarget = answered || item.kind === 'intro';
  const labelHost = useMemo(() => (unit.kind === 'designated-city' ? db.units.find((u) => u.parent === target)?.code ?? target : target), [db, unit, target]);
  const labelFor = useCallback(
    (c: string) => {
      if (onlyTarget && c !== labelHost && c !== target) return null;
      const u = onlyTarget ? unit : db.unit(c);
      if (!u || u.kind === 'unassigned') return null;
      return { text: settings.lang === 'en' ? u.en ?? u.name : u.name, lon: u.label[0], lat: u.label[1] };
    },
    [db, settings.lang, onlyTarget, labelHost, target, unit]
  );
  const showLabels = answered || item.kind === 'intro';
  // optional: the surrounding prefectures, darkened (outlines from the national map, loaded once)
  const [context, setContext] = useState<UnitGeometry['prefs'] | null>(null);
  useEffect(() => {
    if (!settings.studyContext) return setContext(null);
    let alive = true;
    loadNational(db).then((g) => alive && setContext(g.prefs));
    return () => {
      alive = false;
    };
  }, [settings.studyContext, db]);

  return (
    <AtlasMap
      geometry={geo}
      prefCodes={prefs}
      resolve={resolve}
      highlights={highlights}
      hover={item.kind === 'locate' && !answered}
      onSelect={(c) => {
        if (item.kind === 'locate' && !answered && c) onPick(c);
      }}
      labels={showLabels ? settings.mapLabels : 'none'}
      labelFor={labelFor}
      focus={focus}
      hint={answered ? null : hint}
      ring={ring}
      minZoom={0.35}
      context={context}
      className={item.kind === 'locate' && !answered ? 'quiz-locate' : ''}
    />
  );
}

// ------------------------------------------------------------------ question panel
function QuestionPanel({ phase, unit, scope, phone, onPick, onNext, onUndo, onUndoFallback, onFallback }: { phase: Phase; unit: Unit; scope: Scope; phone: boolean; onPick: (c: string | null, extra?: PickExtra) => void; onNext: () => void; onUndo?: () => void; onUndoFallback?: () => void; onFallback: (typed: string) => void }) {
  const { db, settings } = useApp();
  const t = useT();
  const item = phase.item;
  const pref = db.pref(unit.pref)!;
  const showPref = scope.type !== 'pref' || db.isAmbiguousName(unit);

  // phones: the new place in one compact block, 覚えた beside it (the map shows where it is)
  if (item.kind === 'intro' && phone)
    return (
      <div className="qpanel enter">
        <div className="label-small">{t('introTitle')}</div>
        <div className="pres intro">
          <div className="pres-body">
            <div className="pres-main">
              <span className="pres-name">
                <PlaceName unit={unit} furigana={true} />
              </span>
              <span className="pres-kind">
                <EnName unit={unit} />
              </span>
            </div>
            <div className="pres-sub">
              {kindLabel(unit, t)} · {settings.lang === 'ja' ? pref.name : pref.en}
              {unit.parent && <> · {t('parentCity', { city: db.unit(unit.parent)!.name })}</>}
            </div>
          </div>
          <button className="btn primary pres-next" onClick={onNext}>
            {t('introGotIt')}
          </button>
        </div>
      </div>
    );
  if (item.kind === 'intro')
    return (
      <div className="qpanel enter">
        <div className="label-small">{t('introTitle')}</div>
        <p className="muted small">{t('introBody')}</p>
        <div className="answer-card">
          <div className="answer-name">
            <PlaceName unit={unit} furigana={true} />
          </div>
          <div className="answer-en">
            <EnName unit={unit} />
          </div>
          <div className="answer-meta">
            {kindLabel(unit, t)} · {settings.lang === 'ja' ? pref.name : pref.en}
            {unit.parent && <> · {t('parentCity', { city: db.unit(unit.parent)!.name })}</>}
            {unit.gun && <> · {unit.gun}</>}
          </div>
        </div>
        <button className="btn primary wide" onClick={onNext} autoFocus>
          {t('introGotIt')} <kbd>Enter</kbd>
        </button>
      </div>
    );

  const answer = phase.answer;
  const fallback = phase.fallback;
  // in the fallback (typed miss → options), an option or 分からない is graded with the typed attempt attached
  const fbExtra: PickExtra = fallback ? { typed: fallback.typed, viaOptions: true } : {};
  const showOptions = item.kind === 'recognize' && (!item.typed || !!fallback);
  const optionsAllSameSuffix = item.kind === 'recognize' && (item.typed || item.options.every((c) => suffixWord(db.unit(c)!) === suffixWord(unit)));
  const question =
    item.kind === 'recognize' ? (
      <h2 className="question">
        {showPref && <span className="q-pref">{settings.lang === 'ja' ? pref.name : pref.en}</span>}
        {optionsAllSameSuffix ? t('qRecognize', { suffix: settings.lang === 'ja' ? suffixWord(unit) : suffixEn(unit) }) : t('qRecognizeGeneric')}
      </h2>
    ) : (
      <h2 className="question locate">
        {showPref && <span className="q-pref">{settings.lang === 'ja' ? pref.name : pref.en}</span>}
        {settings.lang === 'ja' ? (
          <>
            <span className="q-name">
              <PlaceName unit={unit} />
            </span>
            はどこ？
          </>
        ) : (
          <>
            Where is{' '}
            <span className="q-name">
              <PlaceName unit={unit} />
            </span>
            ?
          </>
        )}
      </h2>
    );
  const fallbackNote = fallback && !answer && (
    <div className="fallback-note" role="status">
      {/* the wrong typed answer (or 分からない), marked like a wrong option (red, with a shake) */}
      <div className={'typed-wrong' + (fallback.typed ? '' : ' gave-up')} aria-label={t('yourAnswer')}>
        <span className="tw-mark" aria-hidden>
          ×
        </span>
        <span className="place-name">{fallback.typed || t('dontKnow')}</span>
        {/* mistyped? back to the typed question (also Ctrl+Z) */}
        {onUndoFallback && (
          <button className="fb-undo" onClick={onUndoFallback} title={t('undoAnswerTitle')}>
            <span aria-hidden>↶</span> {t('undoAnswer')}
          </button>
        )}
      </div>
      <div className="muted small fallback-prompt">{t('fallbackPrompt')}</div>
    </div>
  );
  const options = (
    <div className="options">
      {item.kind === 'recognize' &&
        item.options.map((c, i) => {
          const o = db.unit(c)!;
          const state = !answer ? '' : c === unit.code ? 'is-correct' : c === answer.picked ? 'is-wrong' : 'is-dim';
          return (
            <button key={c} className={`option ${state}`} disabled={!!answer} onClick={() => onPick(c, fbExtra)}>
              <span className="opt-key">{i + 1}</span>
              <span className="opt-name">
                <PlaceName unit={o} />
                {db.isAmbiguousName(o) && <span className="opt-pref">（{db.pref(o.pref)!.name}）</span>}
              </span>
              {answer && settings.lang === 'en' && <span className="opt-en">{o.en}</span>}
            </button>
          );
        })}
    </div>
  );
  // give up without guessing: counts as a wrong answer and shows the solution — except on a typed name
  // question, where it first offers the options (like a missed typed answer)
  const dontKnow = !answer && (
    <button className="btn ghost dont-know" onClick={() => (item.kind === 'recognize' && item.typed && !fallback ? onFallback('') : onPick(null, fbExtra))}>
      {t('dontKnow')}
    </button>
  );

  // phones: question and 分からない on one line; once answered, a one-line result (with 次へ) takes the place of the
  // options / answer box, so the panel doesn't grow over the map (the map itself shows where the place is).
  // The typed answer box is PhoneKeys, under this panel.
  if (phone)
    return (
      <div className="qpanel" key={item.unit + phase.shownAt}>
        {/* (an answered map question: the result names the place, so it takes the question's place too) */}
        {!(answer && item.kind === 'locate') && (
          <div className="q-line">
            {question}
            {dontKnow}
          </div>
        )}
        {item.kind === 'locate' && settings.lang === 'en' && !answer && (
          <div className="q-en">
            <EnName unit={unit} />
          </div>
        )}
        {item.kind === 'locate' && item.guided && !answer && <p className="muted small q-hint">{t('guided')}</p>}
        {answer ? (
          <PhoneResult unit={unit} answer={answer} onNext={onNext} onUndo={onUndo} />
        ) : (
          showOptions && (
            <>
              {fallbackNote}
              {options}
            </>
          )
        )}
      </div>
    );

  return (
    <div className="qpanel" key={item.unit + phase.shownAt}>
      {item.kind === 'recognize' ? (
        <>
          {item.firstTime && <div className="label-small">{t('introTitle')}</div>}
          {question}
          {!showOptions ? (
            // a missed typed answer doesn't count as a miss yet: the question continues as multiple choice
            <TypedAnswer unit={unit} done={!!answer} onDone={(ok, text, second) => (ok ? onPick(unit.code, { typed: text, secondAttempt: second }) : onFallback(text))} />
          ) : (
            <>
              {fallbackNote}
              {options}
            </>
          )}
        </>
      ) : (
        <>
          {question}
          {settings.lang === 'en' && (
            <div className="q-en">
              <EnName unit={unit} />
            </div>
          )}
          {!answer && <p className="muted small">{item.guided ? t('guided') : isTouch() ? t('qLocateHintTouch') : t('qLocateHint')}</p>}
        </>
      )}
      {dontKnow}
      {answer && <Feedback unit={unit} answer={answer} item={item} onNext={onNext} onUndo={onUndo} />}
    </div>
  );
}

function suffixEn(u: Unit): string {
  return u.kind === 'town' ? 'town' : u.kind === 'village' ? 'village' : u.kind === 'special-ward' || u.kind === 'city-ward' ? 'ward' : 'city';
}

/** The result of an answer, with the answer card, a fun fact and the place's notes (phones: PhoneResult). */
function Feedback({ unit, answer, item, onNext, onUndo }: { unit: Unit; answer: NonNullable<Phase['answer']>; item: QuizItem; onNext: () => void; onUndo?: () => void }) {
  const { db, settings } = useApp();
  const t = useT();
  const picked = answer.picked ? db.unit(answer.picked) : null;
  const ref = useRef<HTMLButtonElement>(null);
  // focused for Enter (focusing also scrolls it into view)
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className={`feedback ${answer.correct ? 'ok' : 'ng'}`}>
      <div className="fb-verdict">
        {answer.correct ? '○ ' + t('correct') : '× ' + t('incorrect')}
        {/* misclicked? take the answer back (also Ctrl+Z) */}
        {!answer.correct && onUndo && (
          <button className="fb-undo" onClick={onUndo} title={t('undoAnswerTitle')}>
            <span aria-hidden>↶</span> {t('undoAnswer')}
          </button>
        )}
      </div>
      {answer.correct && answer.viaOptions && <div className="muted small fb-via">{t('fallbackCorrect')}</div>}
      {!answer.correct && answer.typed != null && (
        <div className="fb-yours">
          {t('yourAnswer')}: <span className="place-name">{answer.typed || '—'}</span>
        </div>
      )}
      {!answer.correct && item.kind === 'locate' && picked && (
        <div className="fb-yours">
          {t('yourAnswer')}: <PlaceName unit={picked} furigana={false} /> <span className="muted">({kindLabel(picked, t)})</span>
        </div>
      )}
      <div className="answer-card">
        <div className="answer-name">
          <PlaceName unit={unit} furigana={settings.furigana} />
        </div>
        <div className="answer-en">
          <EnName unit={unit} />
        </div>
        <div className="answer-meta">
          {kindLabel(unit, t)} · {settings.lang === 'ja' ? db.pref(unit.pref)!.name : db.pref(unit.pref)!.en}
          {unit.parent && <> · {t('parentCity', { city: db.unit(unit.parent)!.name })}</>}
        </div>
      </div>
      {settings.funFacts && <FactCard unit={unit} fact={answer.fact} />}
      <PlaceNotes code={unit.code} />
      <button ref={ref} className="btn primary wide" onClick={onNext}>
        {t('next')} <kbd>Enter</kbd>
      </button>
    </div>
  );
}

/**
 * Phones: the result in one compact block where the answer controls were — ○/× with the right name (and what
 * was answered instead), 取り消す after a miss, and 次へ. No answer card, fun fact or notes: the map shows the place.
 */
function PhoneResult({ unit, answer, onNext, onUndo }: { unit: Unit; answer: NonNullable<Phase['answer']>; onNext: () => void; onUndo?: () => void }) {
  const { db, settings } = useApp();
  const t = useT();
  const picked = answer.picked ? db.unit(answer.picked) : null;
  const yours = answer.correct ? null : picked ? <PlaceName unit={picked} furigana={false} /> : answer.typed || t('dontKnow');
  return (
    <div className={`pres ${answer.correct ? 'ok' : 'ng'}`} role="status">
      <div className="pres-body">
        <div className="pres-main">
          <span className="pres-mark" aria-label={answer.correct ? t('correct') : t('incorrect')}>
            {answer.correct ? '○' : '×'}
          </span>
          <span className="pres-name">
            <PlaceName unit={unit} furigana={settings.furigana} />
          </span>
          {settings.lang === 'en' && (
            <span className="pres-kind">
              <EnName unit={unit} />
            </span>
          )}
        </div>
        {(yours || onUndo) && (
          <div className="pres-sub">
            {yours && (
              <span className="pres-yours">
                {t('yourAnswer')}: <span className="place-name">{yours}</span>
              </span>
            )}
            {/* misclicked? take the answer back */}
            {onUndo && (
              <button className="fb-undo" onClick={onUndo} title={t('undoAnswerTitle')}>
                <span aria-hidden>↶</span> {t('undoAnswer')}
              </button>
            )}
          </div>
        )}
      </div>
      <button className="btn primary pres-next" onClick={onNext}>
        {t('next')}
      </button>
    </div>
  );
}

/** phones: a tap anywhere in the study screen but a text box leaves the focus (and so the keyboard) where it is */
const keepFocus = (e: React.MouseEvent) => {
  if (!(e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) e.preventDefault();
};

/**
 * Phones: one answer box for the whole session, at the bottom of the panel (right on top of the keyboard). On a
 * typed question it is the answer box; on the others it stays focused out of sight, so the keyboard doesn't drop
 * and pop up again between questions — it stays up until the user closes it. Enter answers, then continues;
 * 1–4 picks an option.
 */
function PhoneKeys({ phase, unit, onPick, onFallback, onNext }: { phase: Phase; unit: Unit; onPick: (c: string | null, extra?: PickExtra) => void; onFallback: (typed: string) => void; onNext: () => void }) {
  const t = useT();
  const item = phase.item;
  const typing = item.kind === 'recognize' && item.typed && !phase.fallback && !phase.answer;
  const choosing = item.kind === 'recognize' && (!item.typed || !!phase.fallback) && !phase.answer;
  const ty = useTypedAnswer(unit, !typing, (ok, text, second) => (ok ? onPick(unit.code, { typed: text, secondAttempt: second }) : onFallback(text)));
  // every question starts with an empty box
  useLayoutEffect(() => ty.reset(), [item, phase.shownAt]); // eslint-disable-line react-hooks/exhaustive-deps
  // a typed question takes the focus (opening the keyboard if it isn't up); other questions leave it as it is
  useLayoutEffect(() => {
    const el = ty.ref.current;
    if (typing && el && document.activeElement !== el) el.focus({ preventScroll: true });
  }, [typing, item, phase.shownAt]); // eslint-disable-line react-hooks/exhaustive-deps
  // keyboard closed by the user while the box keeps the focus (Android's back button): let go of the focus too, so
  // the next typed question can bring the keyboard back
  useEffect(
    () =>
      onKeyboard((open) => {
        if (!open && document.activeElement === ty.ref.current) ty.ref.current?.blur();
      }),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const answered = !!phase.answer || item.kind === 'intro';
  return (
    <div className={`typed pkeys${typing ? '' : ' kb-only'}${typing && ty.close ? ' close-state' : ''}`}>
      <div className="typed-row">
        <input
          ref={ty.ref}
          lang="ja"
          value={typing ? ty.text : ''}
          placeholder={t('typeAnswer')}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint={typing ? 'go' : 'next'}
          tabIndex={typing ? 0 : -1}
          aria-label={t('typeAnswer')}
          {...ty.imeProps}
          onChange={(e) => {
            const v = e.target.value;
            if (typing) return ty.setText(v);
            // options on screen: 1–4 picks one
            const d = Number(v.slice(-1));
            if (choosing && item.kind === 'recognize' && d >= 1 && d <= item.options.length) onPick(item.options[d - 1], phase.fallback ? { typed: phase.fallback.typed, viaOptions: true } : {});
          }}
          onKeyDown={(e) => {
            if (!ty.isEnter(e)) return;
            e.preventDefault();
            if (answered) onNext();
            else if (typing) ty.submit();
          }}
        />
        {typing && (
          <button className="btn primary" disabled={!ty.text.trim()} onClick={ty.submit}>
            {t('submit')}
          </button>
        )}
      </div>
      {typing && ty.close && (
        <div className="oshii" role="status">
          {t('close')}
          <small>{t('closeBody')}</small>
        </div>
      )}
    </div>
  );
}

function FactCard({ unit, fact }: { unit: Unit; fact: Fact | null }) {
  const { settings } = useApp();
  const t = useT();
  if (!fact) return <div className="fact-card muted">{t('noFacts')}</div>;
  const title = factTitle(fact, settings.lang);
  return (
    <div className="fact-card">
      <div className="label-small">{t('funFact')}</div>
      {title && <div className="fact-title">{title}</div>}
      <p>{renderFact(fact, settings.lang)}</p>
      <div className="fact-src">
        {t('source')}:{' '}
        {fact.source.url ? (
          <a href={fact.source.url} target="_blank" rel="noreferrer" title={fact.verification === 'curated' ? t('factDerived') : undefined}>
            {fact.source.name}
          </a>
        ) : (
          <span>{fact.source.name}</span>
        )}
        {fact.more?.map((m) => (
          <span key={m.url}>
            {' / '}
            <a href={m.url} target="_blank" rel="noreferrer">
              {m.name}
            </a>
          </span>
        ))}{' '}
        · <span>{t(`verification_${fact.verification}` as any)}</span>
        {fact.period && <> · <span>{typeof fact.period === 'string' ? fact.period : fact.period[settings.lang === 'en' ? 'en' : 'ja']}</span></>}
      </div>
    </div>
  );
}
