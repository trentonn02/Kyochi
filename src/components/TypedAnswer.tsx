import { useEffect, useRef, useState } from 'react';
import { useApp, useT } from '../app/context';
import type { Unit } from '../data/types';
import { judgeTyped } from '../quiz/answer';
import { play } from '../sound/sound';

/**
 * Typed answer box. First answer that is one kana (or one kanji) off gets 「惜しい！」 and a second attempt;
 * the answer is graded wrong only after the second miss. Unrelated first answers are graded immediately.
 */
export function TypedAnswer({ unit, done, onDone, onNext }: { unit: Unit; done: boolean; onDone: (correct: boolean, text: string, secondAttempt: boolean) => void; onNext?: () => void }) {
  const { db } = useApp();
  const t = useT();
  const [text, setText] = useState('');
  const [attempt, setAttempt] = useState(1);
  const [close, setClose] = useState(false);
  const [composing, setComposing] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const nextRef = useRef<HTMLButtonElement>(null);
  const showNext = done && !!onNext;
  useEffect(() => {
    if (showNext) nextRef.current?.focus({ preventScroll: true }); // Enter continues, without scrolling the page
  }, [showNext]);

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

  return (
    <div className={`typed ${close && !done ? 'close-state' : ''}`}>
      <div className="typed-row">
        <input
          ref={ref}
          lang="ja"
          value={text}
          disabled={done}
          placeholder={t('typeAnswer')}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => {
            setText(e.target.value);
          }}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onKeyDown={(e) => {
            // Enter while the IME is converting confirms the conversion, not the answer
            if (e.key === 'Enter' && !composing && !(e.nativeEvent as KeyboardEvent).isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          aria-label={t('typeAnswer')}
        />
        {done && onNext ? (
          // answered (phones): 次へ takes the 答える button's place
          <button ref={nextRef} className="btn primary typed-next" onClick={onNext}>
            {t('next')}
          </button>
        ) : (
          <button className="btn primary" disabled={done || !text.trim()} onClick={submit}>
            {t('submit')}
          </button>
        )}
      </div>
      {close && !done ? (
        <div className="oshii" role="status">
          {t('close')}
          <small>{t('closeBody')}</small>
        </div>
      ) : (
        !done && <div className="muted small">{t('typeHint')}</div>
      )}
      {!done && (
        <div className="attempts" aria-hidden>
          <i className={attempt >= 1 ? 'used' : ''} />
          <i className={attempt >= 2 ? 'used' : ''} />
        </div>
      )}
    </div>
  );
}
