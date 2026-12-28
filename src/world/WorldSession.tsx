// A study session in world mode. Works like the main one: a new country is introduced, then asked from four options, then
// typed once it is well known; finding it on the map is asked separately. Same grading and scheduling.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { useApp, useT } from '../app/context';
import { usePhone } from '../app/install';
import { onKeyboard } from '../app/keyboard';
import type { Highlight } from '../components/AtlasMap';
import { BoxToggle, FloatGrip, FloatResize, UiScale, useFloatCard } from '../components/QuestionBox';
import { setStudyIndicator } from '../app/studyIndicator';
import { dailyCapProgress, type QuizItem, type RandomFormat } from '../quiz/planner';
import { reviewFor } from '../settings/settings';
import { play } from '../sound/sound';
import { DEFAULT_OPTIONS, gradeAnswer } from '../srs/scheduler';
import type { Direction } from '../srs/types';
import { isMisspelling, judgeCountry } from './answer';
import { CONTINENTS, continentName, loadMap, WHOLE_WORLD, type Country, type PlacedMap, type World } from './data';
import { circleKm, kmPerUnit, longSide, moved, padded, type Box } from './projection';
import { WorldRandomMenu } from './RandomMenu';
import { subregionName, useW } from './strings';
import { Stat, useWorldVersion, worldPlanner, worldSource } from './WorldStudy';
import { useWorldMap, WorldMap } from './WorldMap';

interface Answer {
  picked: string | null;
  correct: boolean;
  typed?: string;
  viaOptions?: boolean;
  /** accepted although the spelling was a little off */
  misspelled?: boolean;
}
/** 'random': any studied country, on its continent's map; 'whole': the same on one map of the world */
export type SessionMode = 'study' | 'random' | 'whole';
/** fallback: a missed typed answer that goes on as multiple choice (what was typed; '' = 分からない) */
interface Phase {
  item: QuizItem;
  shownAt: number;
  fallback?: string;
  answer?: Answer;
}
const dirOf = (i: QuizItem): Direction => (i.kind === 'locate' ? 'locate' : 'recognize');
const isTyping = (p: Phase) => p.item.kind === 'recognize' && p.item.typed && p.fallback == null && !p.answer;
const isChoosing = (p: Phase) => p.item.kind === 'recognize' && (!p.item.typed || p.fallback != null) && !p.answer;

/** `continent` null: every studied continent, one after another. The random modes ask about any studied country.
 *  `active` false: kept in the background while Settings is open. `onMode`: the random modes switch maps while running. */
export function WorldSession({ world, continent, mode, active, onMode, onExit }: { world: World; continent: string | null; mode: SessionMode; active: boolean; onMode: (m: SessionMode) => void; onExit: () => void }) {
  const { settings } = useApp();
  const { progress } = world;
  const random = mode !== 'study';
  const whole = mode === 'whole';
  const t = useT();
  const w = useW();
  const phone = usePhone();
  const ja = settings.lang === 'ja';
  const planner = useMemo(() => (random ? worldPlanner(world, null, settings) : worldSource(world, continent, settings)), [world, continent, random]); // eslint-disable-line react-hooks/exhaustive-deps
  const [phase, setPhase] = useState<Phase | null>(null);
  const [done, setDone] = useState(false);
  const card = useFloatCard();
  /** the location button: which question it was pressed for, and how often (each press moves the map there again) */
  const [located, setLocated] = useState({ shownAt: 0, n: 0 });
  const [practice, setPractice] = useState(false);
  const [limit, setLimit] = useState(false);
  const limitShown = useRef(planner.dailyLimitReached());
  const [count, setCount] = useState({ answered: 0, correct: 0 });
  const busy = useRef(false);
  /** the question before this one, if it was answered wrong (Ctrl+Z on the next question still takes that answer back) */
  const prev = useRef<Phase | null>(null);
  /** random study: the question that was on screen when an answer was taken back comes next again; and how many
   *  questions in a row came from one continent */
  const queued = useRef<QuizItem | null>(null);
  const streak = useRef<{ continent: string; n: number } | null>(null);
  const streakBefore = useRef<typeof streak.current>(null);
  // random study's settings (the cog at the top), as in the main mode: they apply from the next question
  const perContinent = settings.worldPerContinent;
  const { worldRandomOff, worldFormatsOff } = settings;
  const pickRandom = useCallback(() => {
    const now = Date.now();
    const s = streak.current;
    const only = new Set<string>(CONTINENTS.map((c) => c.id).filter((c) => !worldRandomOff.includes(c)));
    const formatsOff = new Set(worldFormatsOff as RandomFormat[]);
    // on the map of the whole world, one question at a time may come from anywhere, also the same continent again
    const turn = { mix: whole, ...(!s || (whole && perContinent === 1) ? {} : s.n < perContinent ? { stay: s.continent } : { leave: s.continent }) };
    // nothing to ask with these settings: without the formats, or the continents, rather than an empty session
    return planner.randomNext(now, { only, formatsOff, ...turn }) ?? planner.randomNext(now, { formatsOff, ...turn }) ?? planner.randomNext(now, { only, ...turn }) ?? planner.randomNext(now, turn);
  }, [planner, whole, perContinent, worldRandomOff, worldFormatsOff]);

  const advance = useCallback(
    (ahead: boolean) => {
      if (!limitShown.current && planner.dailyLimitReached()) {
        limitShown.current = true;
        return setLimit(true);
      }
      let item: QuizItem | null;
      if (random) {
        const s = streak.current;
        item = queued.current ?? pickRandom();
        queued.current = null;
        if (item) {
          const c = world.country(item.unit)!.pref;
          streakBefore.current = s;
          streak.current = { continent: c, n: s?.continent === c ? s.n + 1 : 1 };
        }
      } else item = planner.next(Date.now(), { practiceAhead: ahead });
      if (!item) {
        setPhase(null);
        setDone(true);
        play('complete');
        return;
      }
      if (item.kind === 'intro') {
        void progress.ensureCard(item.unit, 'recognize');
        play('reveal');
      }
      setPhase({ item, shownAt: Date.now() });
    },
    [planner, progress, random, pickRandom, world]
  );
  // several continents: their maps are fetched ahead, so moving on doesn't wait
  useEffect(() => {
    if (whole) return;
    for (const c of new Set(planner.units.filter((u) => !random || progress.get(u.code, 'recognize')?.reps).map((u) => u.pref))) void loadMap(world, c, settings.worldProjection).catch(() => {});
  }, [world, planner, progress, random, whole, settings.worldProjection]);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    advance(false);
  }, [advance]);

  const answer = useCallback(
    async (picked: string | null, extra: Omit<Answer, 'picked' | 'correct'> = {}) => {
      if (!phase || phase.answer || phase.item.kind === 'intro' || busy.current) return;
      busy.current = true;
      try {
        const { item } = phase;
        const at = world.country(item.unit)!.pref;
        const correct = picked === item.unit;
        const grade = gradeAnswer(correct, { hinted: (item.kind === 'locate' && item.guided) || !!extra.viaOptions });
        const before = progress.level(item.unit);
        await progress.answer(item.unit, dirOf(item), grade, { responseMs: Date.now() - phase.shownAt, scope: random ? 'random' : at }, { ...DEFAULT_OPTIONS, desiredRetention: reviewFor(settings, at).desiredRetention });
        planner.noteAnswered();
        const after = progress.level(item.unit);
        play(correct ? (after > before && after >= 3 ? 'levelUp' : 'correct') : 'incorrect');
        setCount((c) => ({ answered: c.answered + 1, correct: c.correct + (correct ? 1 : 0) }));
        setPhase({ ...phase, answer: { picked, correct, ...extra } });
      } finally {
        busy.current = false;
      }
    },
    [phase, progress, planner, random, world, settings]
  );
  /** an option or 分からない (after a missed typed answer: graded "hard" at best) */
  const choose = (code: string | null) => void answer(code, phase?.fallback != null ? { typed: phase.fallback, viaOptions: true } : {});
  const toFallback = (typed: string) => {
    if (!phase || phase.answer) return;
    play('incorrect');
    setPhase({ ...phase, fallback: typed });
  };
  const canUndo = !!phase && (phase.answer ? !phase.answer.correct && progress.canUndo(phase.item.unit, dirOf(phase.item)) : phase.fallback != null);
  const canGoBack = !!phase && !phase.answer && phase.fallback == null && !!prev.current && progress.canUndo(prev.current.item.unit, dirOf(prev.current.item));
  /** take a wrong answer back and ask the question again; `skipped`: the question on screen, when it was the one before */
  const takeBack = async (p: Phase, skipped?: QuizItem) => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (!(await progress.undoLast())) return;
      planner.noteUndone();
      setCount((c) => ({ ...c, answered: c.answered - 1 }));
      play('tap');
      prev.current = null;
      if (skipped && random) {
        queued.current = skipped;
        streak.current = streakBefore.current;
      }
      setPhase({ item: p.item, shownAt: Date.now(), fallback: p.fallback });
    } finally {
      busy.current = false;
    }
  };
  const undo = async () => {
    if (!phase || !canUndo) return;
    if (phase.answer) return takeBack(phase);
    play('tap');
    setPhase({ item: phase.item, shownAt: Date.now() });
  };
  const next = () => {
    if (!phase) return;
    prev.current = phase.answer && !phase.answer.correct ? phase : null;
    // an introduction is followed at once by a question about the same country
    if (phase.item.kind === 'intro') setPhase({ item: { kind: 'recognize', unit: phase.item.unit, options: planner.options(phase.item.unit), firstTime: true, typed: false }, shownAt: Date.now() });
    else advance(practice);
  };

  // keyboard: 1–4 answers, Enter continues, Ctrl+Z takes a wrong answer back (also from the next question)
  const keys = useRef({ phase, limit, choose, next, undo, canUndo, canGoBack, takeBack });
  keys.current = { phase, limit, choose, next, undo, canUndo, canGoBack, takeBack };
  useEffect(() => {
    if (!active) return;
    const on = (e: KeyboardEvent) => {
      const k = keys.current;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (!k.phase || k.limit) return;
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
        // text being typed keeps its own Ctrl+Z; an empty answer box has none
        if (tag === 'INPUT' && !(k.canGoBack && !(el as HTMLInputElement).value)) return;
        if (k.canUndo) void k.undo();
        else if (k.canGoBack && prev.current) void k.takeBack(prev.current, k.phase.item);
        else return;
        return e.preventDefault();
      }
      if (tag === 'INPUT' || tag === 'BUTTON' || tag === 'SELECT') return;
      if ((e.key === 'Enter' || e.key === ' ') && (k.phase.answer || k.phase.item.kind === 'intro')) {
        e.preventDefault();
        k.next();
      } else if (isChoosing(k.phase) && k.phase.item.kind === 'recognize' && /^[1-4]$/.test(e.key)) k.choose(k.phase.item.options[Number(e.key) - 1] ?? null);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [active]);

  // the continent on screen, in the top bar (on the map of the world it would give the answer away); in extra study with how much of its daily progress cap is reached
  const here = phase ? world.country(phase.item.unit)!.pref : null;
  const version = useWorldVersion(world);
  const cap = useMemo(
    () => (practice && !random && here ? dailyCapProgress(planner.units.filter((u) => u.pref === here), progress) : undefined),
    [practice, random, here, planner, progress, version] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const menu = useMemo(() => (random ? <WorldRandomMenu world={world} mode={mode} onMode={onMode} /> : undefined), [random, world, mode, onMode]);
  useEffect(() => {
    setStudyIndicator(active && here ? { pref: here, random, cap, name: whole ? w('wholeWorld') : continentName(here, ja), capNote: w('capNote'), menu } : null);
  }, [active, here, random, cap, ja, w, whole, menu]);
  useEffect(() => () => setStudyIndicator(null), []);

  // study time: only while the window is in use (input within the last two minutes)
  useEffect(() => {
    if (!active || !here) return;
    let last = Date.now(), input = last, unsaved = 0;
    const onInput = () => (input = Date.now());
    const evs = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;
    evs.forEach((e) => window.addEventListener(e, onInput, { passive: true }));
    const tick = () => {
      const now = Date.now();
      if (document.visibilityState === 'visible' && document.hasFocus() && now - input < 120_000) {
        progress.addTime(here, Math.min(now - last, 5000), now);
        if (++unsaved >= 15) {
          unsaved = 0;
          void progress.saveTime();
        }
      }
      last = now;
    };
    const id = window.setInterval(tick, 1000);
    return () => {
      tick();
      clearInterval(id);
      evs.forEach((e) => window.removeEventListener(e, onInput));
      void progress.saveTime();
    };
  }, [progress, active, here]);

  if (done)
    return (
      <div className="study-lobby enter">
        <div className="lobby-inner">
          <h1 className="lobby-title">{t('sessionDone')}</h1>
          <p className="muted">{w('doneBody')}</p>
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
          </div>
        </div>
      </div>
    );
  if (!phase) return <div className="map-loading">{t('loading')}</div>;
  const left = planner.summary();
  const country = world.country(phase.item.unit)!;
  const at = country.pref;
  return (
    <div ref={card.hostRef} className={`session world side-${settings.studySide}${card.floating ? ' floating' : ''}${card.custom ? ' custom-box' : ''}${phase.answer ? ' answered' : ''}${phone ? ' phone' : ''}`} onMouseDownCapture={phone ? keepFocus : undefined}>
      <div className="session-map">
        <QuizMap world={world} continent={whole ? WHOLE_WORLD : at} phase={phase} located={located.shownAt === phase.shownAt ? located.n : 0} country={country} onPick={(c) => void answer(c)} />
      </div>
      <aside className="session-panel" ref={card.panelRef} style={card.style}>
        <FloatGrip card={card} />
        <div className="session-panel-body">
          <div className="session-top" onPointerDown={card.onMove} onDoubleClick={card.floating ? card.reset : undefined}>
            <button className="back-link" onClick={onExit}>
              ← {t('endSession')}
            </button>
            <BoxToggle />
            <UiScale />
            {practice || random ? (
              <div className="session-count">∞</div>
            ) : (
              <div className="session-remaining" title={`${t('newToday')} · ${t('learning')} · ${t('dueNow')}`}>
                <span className="r-new">{left.newLeft}</span>
                <span className="r-learn">{left.learning}</span>
                <span className="r-due">{left.due}</span>
              </div>
            )}
          </div>
          <div className="session-progress">
            <span style={{ width: `${practice || random ? 100 : (count.answered / Math.max(1, count.answered + left.newLeft + left.learning + left.due)) * 100}%` }} />
          </div>
          <Question
            key={phase.item.unit + phase.shownAt}
            world={world}
            area={continentName(at, ja)}
            phase={phase}
            country={country}
            phone={phone}
            onLocate={whole ? () => (play('tap'), setLocated((l) => ({ shownAt: phase.shownAt, n: l.shownAt === phase.shownAt ? l.n + 1 : 1 }))) : undefined}
            onChoose={choose}
            onGiveUp={() => (isTyping(phase) ? toFallback('') : choose(null))}
            onNext={next}
            onUndo={canUndo ? () => void undo() : undefined}
          />
          {(phone || isTyping(phase)) && (
            <AnswerBox
              key="answer"
              phase={phase}
              country={country}
              all={world.countries()}
              onRight={(typed, misspelled) => void answer(phase.item.unit, { typed, misspelled })}
              onMiss={toFallback}
              onOption={choose}
              onNext={next}
            />
          )}
          {!phone && isTyping(phase) && (
            <button className="btn ghost dont-know" onClick={() => toFallback('')}>
              {t('dontKnow')}
            </button>
          )}
        </div>
        <FloatResize card={card} />
      </aside>
      {limit && (
        <div className="limit-overlay" role="dialog" aria-modal="true" aria-label={t('dailyLimit')}>
          <div className="limit-dialog">
            <h2>
              <span className="limit-star" aria-hidden>
                ★
              </span>
              {t('dailyLimit')}
            </h2>
            <p className="muted small">{w('limitBody')}</p>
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

/** phones: a tap anywhere but the answer box leaves the focus (and so the keyboard) where it is */
const keepFocus = (e: ReactMouseEvent) => {
  if (!(e.target as HTMLElement).closest('input')) e.preventDefault();
};

interface QuizMapProps {
  world: World;
  /** or WHOLE_WORLD */
  continent: string;
  phase: Phase;
  /** how often the location button was pressed for this question */
  located: number;
  country: Country;
  onPick: (c: string) => void;
}
function QuizMap(p: QuizMapProps) {
  const t = useT();
  const { map, failed } = useWorldMap(p.world, p.continent);
  if (!map) return <div className="map-loading">{failed ? t('loadFailed') : t('loading')}</div>;
  return <PlacedQuizMap {...p} map={map} />;
}
function PlacedQuizMap({ world, continent, phase, located, country, onPick, map }: QuizMapProps & { map: PlacedMap }) {
  const whole = continent === WHOLE_WORLD;
  const { projection } = map;
  /** where the country is on this map */
  const { label, bbox } = map.db.unit(country.code)!;
  const { settings } = useApp();
  const { item, answer } = phase;
  const ja = settings.lang === 'ja';
  const target = country.code;
  const asking = item.kind === 'locate' && !answer;
  const highlights = useMemo<Highlight[]>(() => {
    if (item.kind === 'intro') return [{ code: target, kind: 'reveal' }];
    if (item.kind === 'recognize') return [{ code: target, kind: !answer ? 'target' : answer.correct ? 'correct' : 'reveal' }];
    if (!answer) return [];
    return [...(!answer.correct && answer.picked ? [{ code: answer.picked, kind: 'wrong' as const }] : []), { code: target, kind: 'correct' }];
  }, [item, answer, target]);
  // first map question about a country: a circle marks the general area, not centered on the answer
  const hint = useMemo(() => {
    if (!asking || !item.guided) return null;
    const rKm = country.tiny ? 220 : Math.min(1500, Math.max(350, Math.sqrt(country.areaKm2) * 1.1));
    const a = ([...target].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % 360) * (Math.PI / 180);
    const [lon, lat] = moved(projection, label, Math.cos(a) * rKm * 0.4, Math.sin(a) * rKm * 0.4);
    return { lon, lat, rKm: circleKm(projection, [lon, lat], rKm) };
  }, [asking, item, country, target, projection, label]);
  // Tiny countries are treated like Tokyo's islands: a ring marks the one meant, and where several lie close together the
  // map moves to the whole group (so the answer isn't given away), then back for the next ordinary country.
  // On the map of the whole world only for naming: moving there would show where to look.
  const group = useMemo(() => {
    if (!whole) return map.groups.find((x) => x.codes.includes(target)) ?? null;
    const g = world.groups(country.pref).find((x) => x.codes.includes(target));
    if (!g || item.kind === 'locate') return null;
    const at = g.codes.map((c) => map.db.unit(c)!.label);
    const xs = at.map((p) => p[0]), ys = at.map((p) => p[1]);
    return { ...g, box: padded([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], 500 / kmPerUnit(projection, ys[0])) };
  }, [world, whole, map, projection, country.pref, target, item.kind]);
  const ring = useMemo(() => (country.tiny && item.kind === 'recognize' ? { lon: label[0], lat: label[1], rKm: circleKm(projection, label, Math.max(4, Math.sqrt(country.areaKm2 / Math.PI) * 2.6)) } : null), [country, item.kind, projection, label]);
  const focus = useMemo(() => {
    // the location button: the country with some of its surroundings, whatever its size (less of them around a huge one)
    if (located) {
      const b = bbox as Box;
      return { codes: [] as string[], boxes: [padded(b, Math.min(longSide(b) * 1.25, projection === 'mercator' ? 25 : 5))], key: `located${phase.shownAt}-${located}`, maxZoom: 40 };
    }
    const zoom = settings.reviewAutoZoom && !asking;
    if (group && !zoom) return { codes: [] as string[], boxes: [group.box], key: 'group' + group.id + (settings.reviewAutoZoom ? phase.shownAt : ''), maxZoom: 14 };
    if (!zoom) return { codes: [] as string[], key: 'all' + (settings.reviewAutoZoom ? phase.shownAt : ''), maxZoom: 1 };
    const others = item.kind === 'locate' ? (answer?.picked && !answer.correct ? [answer.picked] : []) : country.neighbors;
    return { codes: [target, ...others], key: `${item.kind}${phase.shownAt}`, maxZoom: whole ? (country.tiny ? 40 : 12) : country.tiny ? 14 : 5 };
  }, [whole, settings.reviewAutoZoom, asking, phase.shownAt, item, answer, country, target, group, located, bbox, projection]);
  // once the answer is out, only that country is named
  const named = !!answer || item.kind === 'intro';
  const labelFor = useCallback((c: string) => (c === target ? { text: ja ? country.name : country.en, lon: label[0], lat: label[1] } : null), [target, country, ja, label]);
  return (
    <WorldMap
      world={world}
      continent={continent}
      resolve={(c) => (world.country(c)?.kind === 'unassigned' ? null : c)}
      highlights={highlights}
      hover={asking}
      onSelect={(c) => asking && c && onPick(c)}
      labels={named ? settings.mapLabels : 'none'}
      labelFor={labelFor}
      focus={focus}
      hint={hint}
      ring={ring}
      minZoom={0.6}
      className={asking ? 'quiz-locate' : ''}
    />
  );
}

function Question({ world, area, phase, country, phone, onLocate, onChoose, onGiveUp, onNext, onUndo }: { world: World; area: string; phase: Phase; country: Country; phone: boolean; /** "Which country is this?" on the map of the whole world */ onLocate?: () => void; onChoose: (c: string) => void; onGiveUp: () => void; onNext: () => void; onUndo?: () => void }) {
  const { settings } = useApp();
  const t = useT();
  const w = useW();
  const ja = settings.lang === 'ja';
  const name = (c: Country) => (ja ? c.name : c.en);
  const other = ja ? country.en : country.name;
  const nextRef = useRef<HTMLButtonElement>(null);
  const { item, answer, fallback } = phase;
  const settled = !!answer || item.kind === 'intro';
  useEffect(() => {
    if (settled && !phone) nextRef.current?.focus();
  }, [settled, phone]);
  const undoBtn = onUndo && (
    <button className="fb-undo" onClick={onUndo} title={t('undoAnswerTitle')}>
      <span aria-hidden>↶</span> {t('undoAnswer')}
    </button>
  );
  const nextBtn = (
    <button ref={nextRef} className={`btn primary ${phone ? 'pres-next' : 'wide'}`} onClick={onNext}>
      {item.kind === 'intro' ? t('introGotIt') : t('next')} {!phone && <kbd>Enter</kbd>}
    </button>
  );
  const sub = subregionName(country.sub, ja);
  const picked = answer?.picked ? world.country(answer.picked) : null;
  const yours = !answer || answer.correct ? null : picked ? name(picked) : answer.typed || t('dontKnow');

  if (settled && phone)
    return (
      <div className="qpanel">
        {item.kind === 'intro' && <div className="label-small">{w('newCountry')}</div>}
        <div className={`pres ${!answer ? 'intro' : answer.correct ? 'ok' : 'ng'}`} role="status">
          <div className="pres-body">
            <div className="pres-main">
              {answer && (
                <span className="pres-mark" aria-label={answer.correct ? t('correct') : t('incorrect')}>
                  {answer.correct ? '○' : '×'}
                </span>
              )}
              <span className="pres-name">{name(country)}</span>
              {settings.showEnglish && <span className="pres-kind">{other}</span>}
            </div>
            <div className="pres-sub">
              <span className="pres-yours">{yours ? `${t('yourAnswer')}: ${yours}` : answer?.misspelled ? w('misspelled', { s: answer.typed! }) : sub}</span>
              {answer && undoBtn}
            </div>
          </div>
          {nextBtn}
        </div>
      </div>
    );
  const card = (
    <div className="answer-card">
      <div className="answer-name">{name(country)}</div>
      {settings.showEnglish && <div className="answer-en">{other}</div>}
      <div className="answer-meta">
        {sub} · {area}
      </div>
    </div>
  );
  if (item.kind === 'intro')
    return (
      <div className="qpanel enter">
        <div className="label-small">{w('newCountry')}</div>
        <p className="muted small">{t('introBody')}</p>
        {card}
        {nextBtn}
      </div>
    );
  const dontKnow = !answer && (
    <button className="btn ghost dont-know" onClick={onGiveUp}>
      {t('dontKnow')}
    </button>
  );
  const question =
    item.kind === 'recognize' ? (
      <h2 className="question">
        {w('which')}
        {onLocate && (
          // (the focus stays where it is, so the number keys and the answer box go on working)
          <button className="locate-btn" title={w('locate')} aria-label={w('locate')} onMouseDown={(e) => e.preventDefault()} onClick={onLocate}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden>
              <path d="M12 21.5s-7-6.6-7-12a7 7 0 0 1 14 0c0 5.4-7 12-7 12Z" />
              <circle cx="12" cy="9.5" r="2.6" />
            </svg>
          </button>
        )}
      </h2>
    ) : (
      <h2 className="question locate">
        {ja ? (
          <>
            <span className="q-name">{country.name}</span>はどこ？
          </>
        ) : (
          <>
            Where is <span className="q-name">{country.en}</span>?
          </>
        )}
      </h2>
    );
  const typed = item.kind === 'recognize' && item.typed && fallback == null;
  return (
    <div className="qpanel">
      {phone ? (
        <div className="q-line">
          {question}
          {dontKnow}
        </div>
      ) : (
        question
      )}
      {item.kind === 'locate' && !answer && !item.guided && !phone && <p className="muted small">{t('qLocateHint')}</p>}
      {fallback != null && !answer && (
        <div className="fallback-note" role="status">
          <div className={'typed-wrong' + (fallback ? '' : ' gave-up')}>
            <span className="tw-mark" aria-hidden>
              ×
            </span>
            <span className="place-name">{fallback || t('dontKnow')}</span>
            {undoBtn}
          </div>
          <div className="muted small fallback-prompt">{t('fallbackPrompt')}</div>
        </div>
      )}
      {item.kind === 'recognize' && !typed && (
        <div className="options">
          {item.options.map((c, i) => (
            <button key={c} className={`option ${!answer ? '' : c === country.code ? 'is-correct' : c === answer.picked ? 'is-wrong' : 'is-dim'}`} disabled={!!answer} onClick={() => onChoose(c)}>
              <span className="opt-key">{i + 1}</span>
              <span className="opt-name">{name(world.country(c)!)}</span>
            </button>
          ))}
        </div>
      )}
      {!phone && !typed && dontKnow}
      {answer && (
        <div className={`feedback ${answer.correct ? 'ok' : 'ng'}`}>
          <div className="fb-verdict">
            {answer.correct ? '○ ' + t('correct') : '× ' + t('incorrect')}
            {undoBtn}
          </div>
          {answer.correct && answer.viaOptions && <div className="muted small fb-via">{t('fallbackCorrect')}</div>}
          {answer.misspelled && <div className="muted small fb-via">{w('misspelled', { s: answer.typed! })}</div>}
          {yours && (
            <div className="fb-yours">
              {t('yourAnswer')}: <span className="place-name">{yours}</span>
            </div>
          )}
          {card}
          {nextBtn}
        </div>
      )}
    </div>
  );
}

/**
 * The typed answer. On phones it stays for the whole session: out of sight but focused on other questions, so the
 * keyboard stays up between questions until the user closes it (as in the main mode).
 */
function AnswerBox({ phase, country, all, onRight, onMiss, onOption, onNext }: { phase: Phase; country: Country; all: Country[]; onRight: (typed: string, misspelled?: boolean) => void; onMiss: (typed: string) => void; onOption: (c: string) => void; onNext: () => void }) {
  const t = useT();
  const w = useW();
  const { settings } = useApp();
  const [text, setText] = useState('');
  const [close, setClose] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const typing = isTyping(phase);
  useLayoutEffect(() => {
    setText('');
    setClose(false);
    if (typing) ref.current?.focus({ preventScroll: true });
  }, [phase.item, phase.shownAt, typing]);
  useEffect(
    () =>
      onKeyboard((open) => {
        if (!open && document.activeElement === ref.current) ref.current?.blur();
      }),
    []
  );
  const submit = () => {
    if (!typing || !text.trim()) return;
    const v = judgeCountry(text, country, all);
    if (v === 'correct') return onRight(text);
    if (settings.worldSpelling && isMisspelling(text, country, all)) return onRight(text.trim(), true);
    // one letter off: a second try, keeping the text for a quick fix
    if (v === 'close' && !close) {
      setClose(true);
      play('close');
      requestAnimationFrame(() => ref.current?.select());
      return;
    }
    onMiss(text);
  };
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (phase.answer || phase.item.kind === 'intro') onNext();
    else submit();
  };
  return (
    <div className={`typed pkeys${typing ? '' : ' kb-only'}${close ? ' close-state' : ''}`}>
      <div className="typed-row">
        <input
          ref={ref}
          lang={settings.lang}
          value={typing ? text : ''}
          placeholder={w('typeAnswer')}
          aria-label={w('typeAnswer')}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint={typing ? 'go' : 'next'}
          tabIndex={typing ? 0 : -1}
          onChange={(e) => {
            if (typing) return setText(e.target.value);
            const n = Number(e.target.value.slice(-1));
            if (isChoosing(phase) && phase.item.kind === 'recognize' && phase.item.options[n - 1]) onOption(phase.item.options[n - 1]);
          }}
          onKeyDown={onKey}
        />
        {typing && (
          <button className="btn primary" disabled={!text.trim()} onClick={submit}>
            {t('submit')}
          </button>
        )}
      </div>
      {typing && close ? (
        <div className="oshii" role="status">
          {t('close')}
          <small>{t('closeBody')}</small>
        </div>
      ) : (
        typing && <div className="muted small world-type-hint">{w('typeHint')}</div>
      )}
    </div>
  );
}
