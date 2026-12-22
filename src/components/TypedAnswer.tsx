import { useEffect, useRef, useState } from 'react';
import { useApp, useT } from '../app/context';
import type { Unit } from '../data/types';
import { judgeTyped } from '../quiz/answer';
import { play } from '../sound/sound';

type OnDone = (correct: boolean, text: string, secondAttempt: boolean) => void;

/**
 * Grading of a typed answer. First answer that is one kana (or one kanji) off gets 「惜しい！」 and a second attempt;
 * the answer is graded wrong only after the second miss. Unrelated first answers are graded immediately.
 * (Shared by the answer box below and the phone study screen's always-there answer bar.)
 */
export function useTypedAnswer(unit: Unit, done: boolean, onDone: OnDone) {
  const { db } = useApp();
  const [text, setText] = useState('');
  const [attempt, setAttempt] = useState(1);
  const [close, setClose] = useState(false);
  const composing = useRef(false);
  const ref = useRef<HTMLInputElement>(null);
  const submit = () => {
    if (done || !text.trim()) return;
    const parent = unit.parent ? db.unit(unit.parent) : null;
    const v = judgeTyped(text, unit, parent);
    if (v === 'correct') return onDone(true, text, attempt > 1);
    if (v === 'close' && attempt === 1) {
      setAttempt(2);
      setClose(true);
      play('close');
      // keep the text so a one-character fix is quick
      requestAnimationFrame(() => ref.current?.select());
      return;
    }
    onDone(false, text, attempt > 1);
  };
  const reset = () => {
    setText('');
    setAttempt(1);
    setClose(false);
  };
  /** Enter while the IME is converting confirms the conversion, not the answer */
  const isEnter = (e: React.KeyboardEvent) => e.key === 'Enter' && !composing.current && !(e.nativeEvent as KeyboardEvent).isComposing;
  const imeProps = {
    onCompositionStart: () => (composing.current = true),
    onCompositionEnd: () => (composing.current = false),
  };
  return { text, setText, close, submit, reset, ref, isEnter, imeProps };
}

/** Typed answer box (desktop and larger screens). */
export function TypedAnswer({ unit, done, onDone, onNext }: { unit: Unit; done: boolean; onDone: OnDone; onNext?: () => void }) {
  const t = useT();
  const ty = useTypedAnswer(unit, done, onDone);
  useEffect(() => {
    ty.ref.current?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const nextRef = useRef<HTMLButtonElement>(null);
  const showNext = done && !!onNext;
  useEffect(() => {
    if (showNext) nextRef.current?.focus({ preventScroll: true }); // Enter continues, without scrolling the page
  }, [showNext]);

  return (
    <div className={`typed ${ty.close && !done ? 'close-state' : ''}`}>
      <div className="typed-row">
        <input
          ref={ty.ref}
          lang="ja"
          value={ty.text}
          disabled={done}
          placeholder={t('typeAnswer')}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => ty.setText(e.target.value)}
          {...ty.imeProps}
          onKeyDown={(e) => {
            if (ty.isEnter(e)) {
              e.preventDefault();
              ty.submit();
            }
          }}
          aria-label={t('typeAnswer')}
        />
        {done && onNext ? (
          <button ref={nextRef} className="btn primary typed-next" onClick={onNext}>
            {t('next')}
          </button>
        ) : (
          <button className="btn primary" disabled={done || !ty.text.trim()} onClick={ty.submit}>
            {t('submit')}
          </button>
        )}
      </div>
      {ty.close && !done ? (
        <div className="oshii" role="status">
          {t('close')}
          <small>{t('closeBody')}</small>
        </div>
      ) : (
        !done && <div className="muted small">{t('typeHint')}</div>
      )}
    </div>
  );
}
