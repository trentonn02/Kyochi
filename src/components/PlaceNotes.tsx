// Personal notes about a place. Stored per unit code in the 'meta' store (key "<prefix><code>", study notes use
// "note:", the travel journal "tripnote:"), so they are included in Export/Import and in the desktop app's
// progress file. Saved automatically while typing.
import { useEffect, useRef, useState } from 'react';
import { useT } from '../app/context';
import { deleteMeta, getMeta, setMeta } from '../storage/store';

const SAVE_DELAY = 600;

interface Props {
  code: string;
  /** meta key prefix (default: study notes) */
  prefix?: string;
  label?: string;
  placeholder?: string;
  /** textarea height range in px (it grows with the text) */
  minHeight?: number;
  maxHeight?: number;
  className?: string;
}

export function PlaceNotes({ code, prefix = 'note:', label, placeholder, minHeight = 64, maxHeight = 240, className }: Props) {
  const t = useT();
  const key = (c: string) => prefix + c;
  const [text, setText] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef({ code, text: '', dirty: false });
  const area = useRef<HTMLTextAreaElement>(null);

  const save = async (c: string, v: string) => {
    const s = v.replace(/\s+$/, '');
    if (s) await setMeta(key(c), s);
    else await deleteMeta(key(c));
    latest.current.dirty = false;
    setSaved(true);
  };

  // load this place's note; flush any unsaved edit when switching place or unmounting
  useEffect(() => {
    let alive = true;
    setLoaded(false);
    setSaved(false);
    getMeta<string>(key(code)).then((v) => {
      if (!alive) return;
      setText(v ?? '');
      latest.current = { code, text: v ?? '', dirty: false };
      setLoaded(true);
    });
    return () => {
      alive = false;
      clearTimeout(timer.current);
      const l = latest.current;
      if (l.dirty) void save(l.code, l.text);
    };
  }, [code, prefix]); // eslint-disable-line react-hooks/exhaustive-deps

  // grow with the content
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(maxHeight, Math.max(minHeight, el.scrollHeight + 2)) + 'px';
  }, [text, loaded, minHeight, maxHeight]);

  const onChange = (v: string) => {
    setText(v);
    setSaved(false);
    latest.current = { code, text: v, dirty: true };
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(code, v), SAVE_DELAY);
  };

  return (
    <div className={'place-notes ' + (className ?? '')}>
      <div className="notes-head">
        <span className="label-small">{label ?? t('notes')}</span>
        {saved && <span className="notes-saved small">✓ {t('notesSaved')}</span>}
      </div>
      <textarea
        ref={area}
        value={text}
        disabled={!loaded}
        placeholder={placeholder ?? t('notesPlaceholder')}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => {
          if (latest.current.dirty) {
            clearTimeout(timer.current);
            void save(code, latest.current.text);
          }
        }}
        // keep Enter/1-4 inside the box (the quiz and the travel log use them as shortcuts)
        onKeyDown={(e) => e.stopPropagation()}
        rows={3}
        spellCheck={false}
      />
    </div>
  );
}
