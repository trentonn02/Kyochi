import { useApp, useT } from '../app/context';
import { currentRetrievability } from '../srs/scheduler';
import type { Direction } from '../srs/types';

/** Per-skill learning statistics (the two directions are tracked independently). */
export function CardStats({ unit }: { unit: string }) {
  const { progress, settings } = useApp();
  const t = useT();
  const now = Date.now();
  const fmtDate = (ts: number) => new Date(ts).toLocaleDateString(settings.lang === 'ja' ? 'ja-JP' : 'en-GB', { month: 'short', day: 'numeric' });
  const rows: [Direction, string][] = [
    ['recognize', t('dirRecognize')],
    ['locate', t('dirLocate')],
  ];
  return (
    <table className="card-stats">
      <tbody>
        {rows.map(([dir, label]) => {
          const c = progress.get(unit, dir);
          if (!c || c.reps === 0)
            return (
              <tr key={dir}>
                <th>{label}</th>
                <td colSpan={4} className="muted">
                  {t('notStarted')}
                </td>
              </tr>
            );
          const r = currentRetrievability(c, now);
          return (
            <tr key={dir}>
              <th>{label}</th>
              <td title={t('reviews')}>
                <span className="ok">{c.correct}</span>/<span className="ng">{c.incorrect}</span>
              </td>
              <td title={t('stability')}>{t('days', { n: c.stability < 1 ? c.stability.toFixed(1) : Math.round(c.stability) })}</td>
              <td title={t('retention')}>{Math.round(r * 100)}%</td>
              <td title={t('nextReview')}>{c.due <= now ? t('dueNow') : fmtDate(c.due)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
