// The study screen's "i" guide: how answers are graded and how FSRS schedules the next review.
// Keep this in step with srs/scheduler.ts, srs/fsrs.ts, srs/mastery.ts, srs/tiers.ts and quiz/planner.ts: the numbers
// below come from their constants where they exist, but the wording must be updated by hand when the rules change.
import { useEffect, useRef, type ReactNode } from 'react';
import { useApp, useT } from '../app/context';
import { nextInterval, retrievability } from '../srs/fsrs';
import {
  DEFAULT_OPTIONS,
  DORMANT_FACTOR,
  DORMANT_MIN_DAYS,
  LEARNING_STEPS_MIN,
  RECOVER_MIN_STABILITY,
  RECOVER_SHARE,
  RELEARNING_STEPS_MIN,
} from '../srs/scheduler';
import { LEVEL_COLORS } from '../srs/mastery';
import { TIER_COLORS } from '../srs/tiers';
import { MAX_IN_FLIGHT, NEW_GAP } from '../quiz/planner';
import { DEFAULT_SETTINGS, RANDOM_PER_PREF_RANGE } from '../settings/settings';

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** A forgetting curve with four reviews: recall drops to the target, each review resets it, and the gaps grow. */
function CurveFigure({ target, ja }: { target: number; ja: boolean }) {
  const W = 300, H = 120, L = 30, B = 18, LO = Math.min(0.7, target - 0.1);
  const stab = [1.5, 4, 10, 24]; // stability after each review (illustrative)
  const reviews = [0];
  for (const s of stab.slice(0, -1)) reviews.push(reviews[reviews.length - 1] + nextInterval(s, target));
  const days = reviews[reviews.length - 1] * 1.35;
  const x = (d: number) => L + (d / days) * (W - L - 6);
  const y = (r: number) => 6 + ((1 - r) / (1 - LO)) * (H - B - 6);
  let path = '';
  reviews.forEach((d0, i) => {
    const end = i + 1 < reviews.length ? reviews[i + 1] : days;
    for (let k = 0; k <= 40; k++) {
      const d = d0 + ((end - d0) * k) / 40;
      path += `${k || i ? 'L' : 'M'}${x(d).toFixed(1)},${y(retrievability(d - d0, stab[i])).toFixed(1)}`;
    }
  });
  return (
    <svg className="guide-curve" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={ja ? '忘却曲線と復習' : 'Forgetting curve and reviews'}>
      <line x1={L} y1={y(target)} x2={W - 6} y2={y(target)} className="gc-target" />
      <text x={L + 4} y={y(target) + 11} className="gc-label">
        {ja ? `目標 ${pct(target)}` : `target ${pct(target)}`}
      </text>
      <line x1={L} y1={y(LO)} x2={W - 6} y2={y(LO)} className="gc-axis" />
      <line x1={L} y1={y(LO)} x2={L} y2={y(1)} className="gc-axis" />
      <text x={L - 4} y={y(1) + 4} textAnchor="end" className="gc-label">100%</text>
      <text x={L - 4} y={y(LO) + 3} textAnchor="end" className="gc-label">{pct(LO)}</text>
      <path d={path} className="gc-line" />
      {reviews.map((d) => (
        <circle key={d} cx={x(d)} cy={y(1)} r={3} className="gc-dot" />
      ))}
      <text x={W - 6} y={H - 4} textAnchor="end" className="gc-label">
        {ja ? '日数 →（●＝復習）' : 'days → (● = review)'}
      </text>
    </svg>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="guide-sec">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

export function SrsGuide({ retention, onClose }: { retention: number; onClose: () => void }) {
  const { settings } = useApp();
  const t = useT();
  const ja = settings.lang === 'ja';
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
      e.stopPropagation(); // the study screen's shortcuts (1–4, Enter, Ctrl+Z…) stay off while the guide is open
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose]);

  const [l1, l2] = LEARNING_STEPS_MIN;
  const relearn = RELEARNING_STEPS_MIN[0];
  const def = DEFAULT_OPTIONS.desiredRetention;
  const newPerDay = DEFAULT_SETTINGS.newPerDay;
  const tiers = (
    <span className="guide-tiers">
      <i style={{ background: TIER_COLORS.bronze }} />
      {ja ? '銅 50%超' : 'bronze > 50%'}
      <i style={{ background: TIER_COLORS.silver }} />
      {ja ? '銀 75%超' : 'silver > 75%'}
      <i style={{ background: TIER_COLORS.gold }} />
      {ja ? '金 90%超' : 'gold > 90%'}
      <i style={{ background: TIER_COLORS.diamond }} />
      {ja ? 'ダイヤ 98%超' : 'diamond > 98%'}
    </span>
  );

  return (
    <div className="guide-overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="guide-dialog" role="dialog" aria-modal="true" aria-label={t('srsGuide')} tabIndex={-1} ref={box}>
        <div className="guide-head">
          <h2>{t('srsGuide')}</h2>
          <button className="guide-close" onClick={onClose} aria-label={t('guideClose')} title={t('guideClose')}>
            ×
          </button>
        </div>
        <div className="guide-body">
          {ja ? (
            <>
              <p className="guide-lead">
                郷知は、忘れかけた頃にもう一度出題することで記憶を長持ちさせます。いつ出題するかは <b>FSRS</b>（Anki
                でも使われている間隔反復のアルゴリズム）が、あなたの解答の記録から区域ごとに計算します。自分で「簡単／難しい」を選ぶ必要はありません。
              </p>

              <Section title="1. 区域ごとに二つの問題">
                <ul>
                  <li>
                    <b>名前</b>：地図で示された場所の名前を答えます（最初は4択、慣れると入力）。
                  </li>
                  <li>
                    <b>場所</b>：名前を見て、地図上でその区域をクリックします。
                  </li>
                </ul>
                <p>二つは別々のカードとして記録され、それぞれ独立に復習日が決まります。場所の問題は、名前の問題が練習段階を終えてから始まり、最初の一回は大まかな範囲が示されます（ガイド付き）。</p>
              </Section>

              <Section title="2. 解答の自動評価">
                <table className="guide-grades">
                  <tbody>
                    <tr>
                      <th className="g-again">もう一度</th>
                      <td>不正解、または「分からない」。</td>
                    </tr>
                    <tr>
                      <th className="g-hard">難しい</th>
                      <td>
                        助けを借りて正解した場合：ガイド付きの場所問題、または入力で間違えて選択肢から正解した場合。
                      </td>
                    </tr>
                    <tr>
                      <th className="g-good">正解</th>
                      <td>それ以外の正解。</td>
                    </tr>
                  </tbody>
                </table>
                <p>答えるまでにかかった時間は評価に影響しません。ゆっくり考えても、正解なら「正解」です。</p>
                <p>入力した名前が1文字違いのときは「惜しい！」と出て、もう一度入力できます。打ち間違いを防ぐためのもので、二回目で正解すれば一回目の正解と同じ「正解」になります。</p>
                <p className="muted small">「取り消す」（Ctrl+Z）で取り消した解答は、記録ごと元の状態に戻ります。</p>
              </Section>

              <Section title="3. 最初の練習段階">
                <p>
                  新しい区域は、まず名前・読み・場所を確かめてから、4択問題で覚えます。正解すると {l2} 分後にもう一度出題され、そこでも正解すると練習段階を終え、翌日以降の復習に移ります。間違えると {l1}{' '}
                  分後にやり直しです。
                </p>
              </Section>

              <Section title="4. 記憶の三つの数値（FSRS）">
                <dl className="guide-terms">
                  <dt>安定度</dt>
                  <dd>記憶の強さ。思い出せる確率が90%まで下がるのにかかる日数です。復習のたびに伸びます。</dd>
                  <dt>想起確率</dt>
                  <dd>今その区域を思い出せる確率。最後の復習から時間が経つほど下がり、安定度が高いほどゆっくり下がります。</dd>
                  <dt>難易度</dt>
                  <dd>1〜10。間違えると上がり、正解を重ねると下がります。難しい区域ほど安定度の伸びが小さくなります。</dd>
                </dl>
                <CurveFigure target={retention} ja />
                <p>
                  想起確率が<b>目標想起率</b>まで下がる日が次の復習日です（この区域では {pct(retention)}、標準 {pct(def)}）。目標を上げると復習の間隔は短く回数は多くなり、下げるとその逆になります。目標想起率と1日の新規数は、学習画面の都道府県ごとの設定で変えられます。
                </p>
              </Section>

              <Section title="5. 復習のたびに起きること">
                <ul>
                  <li>
                    <b>正解</b>：安定度が大きく伸び、間隔が広がります。忘れかけていた（想起確率が低かった）ときほど大きく伸びます。
                  </li>
                  <li>
                    <b>難しい</b>：伸びは小さめ。間隔はあまり広がりません。
                  </li>
                  <li>
                    <b>もう一度</b>：安定度が下がり、{relearn} 分後に覚え直します。その後また復習に戻ります。
                  </li>
                </ul>
                <p>
                  一度よく覚えた区域（安定度 {RECOVER_MIN_STABILITY} 日以上）を忘れた場合は、覚え直した後、以前の最高安定度の {pct(RECOVER_SHARE)} から再開するので、早く元に戻ります。ただし長い間（予定間隔の {DORMANT_FACTOR}{' '}
                  倍以上かつ {DORMANT_MIN_DAYS} 日以上）復習しなかった場合は、本当に忘れたものとして最初からになります。
                </p>
                <p>同じ区域を同じ日に何度正解しても、記憶が強くなるのは1日1回目の正解だけです（間違いは毎回記録されます）。間隔は数日以上なら前後5%ほど散らし、同じ日に覚えた区域が同じ日にまとめて来ないようにしています。</p>
              </Section>

              <Section title="6. 出題の順番">
                <ol>
                  <li>時間になった練習段階の問題</li>
                  <li>期限が来た復習（想起確率の低い順）</li>
                  <li>新しい区域：復習の合間に混ぜて出題します（新しい区域どうしの間は最低 {NEW_GAP} 問空け、練習段階中の区域は同時に最大 {MAX_IN_FLIGHT} つまで）</li>
                </ol>
                <p>
                  新しい区域は1日に都道府県ごと {newPerDay} 件まで（標準）。画面上部の数字は「{t('newToday')}・{t('learning')}・{t('dueNow')}」の残りです。1日の区切りの時刻とタイムゾーンは設定で変えられます。
                </p>
                <p>名前の問題は、その区域が「{t('level3')}」に達すると4択から入力式に変わります。入力で間違えると選択肢が出ますが、そこで正解しても評価は「難しい」です。</p>
              </Section>

              <Section title="7. 追加練習（もっと練習する）">
                <p>今日の新しい区域と期限の来た復習がすべて終わると、学習はいったん完了です。そこから「もっと練習する」で続けられます。</p>
                <ul>
                  <li>
                    <b>出題</b>：今日まだ段階が上がる余地のある区域を優先し、その中で想起確率の低い（忘れかけている）ものから出します。余地のある区域がなくなると、残りの区域を練習します。
                  </li>
                  <li>
                    <b>記録</b>：追加練習の解答も本当の復習として記録され、FSRS の計算に入ります。間違えた区域は覚え直しになり、正解すれば次の復習日が延びることがあります。
                  </li>
                  <li>
                    <b>1日1回まで</b>：覚えた区域（練習段階を終えたもの）が追加練習で強くなるのは、名前・場所それぞれ1日1回目の正解だけです。2回目以降の正解は回数として数えますが、記憶の強さと復習日は変わりません。何度も繰り返して段階を水増しできないようにするためです。練習段階中の区域は、いつでも先に進めます。
                  </li>
                  <li>
                    <b>今日の上達上限</b>：追加練習中は、画面上部の都道府県名の横に、その都道府県で今日これ以上上がらない区域の割合（%）が出ます。今日これ以上上達できない都道府県（期限の復習も新しい区域も残っていない）には ★ が付きます。範囲全体が上限に達すると知らせが出ますが、そのまま練習を続けることもできます。
                  </li>
                  <li>
                    <b>学習中の都道府県をまとめて</b>学習しているときは、復習と同じ順に、まだ上達できる都道府県から追加練習します。
                  </li>
                </ul>
              </Section>

              <Section title="8. ランダム学習">
                <p>一度でも学習した区域から、ランダムに出題します。まだ学習していない区域は出ません。今日まだ段階が上がる区域が優先され、解答は通常の復習と同じように各都道府県に記録されます。画面上部の ⚙ で次の設定を変えられます。</p>
                <ul>
                  <li>
                    <b>地図</b>：「日本全体」は日本全体の地図を表示し、問題の都道府県が変わると地図が自動でそこへ移動します。「都道府県ごと」は問題ごとにその都道府県の地図を表示します。
                  </li>
                  <li>
                    <b>同じ都道府県から</b>：別の都道府県に移るまでに、同じ都道府県から続けて出す問題数（{RANDOM_PER_PREF_RANGE[0]}〜{RANDOM_PER_PREF_RANGE[1]} 問）。
                  </li>
                  <li>
                    <b>出題形式</b>：選択式・入力式・地図で探すを、それぞれオン・オフできます（1つは必ずオン）。名前を答える問題は、ふだんは区域の段階に合わせて選択式か入力式になりますが、片方をオフにするともう片方で出題されます。地図の練習をまだしていない区域は「地図で探す」では出題されません。
                  </li>
                  <li>
                    <b>出題する都道府県</b>：一度でも復習した都道府県が並び、クリックでオン・オフを切り替えられます。オンの都道府県だけが出題されます（「学習中」の設定とは別です）。
                  </li>
                </ul>
              </Section>

              <Section title="9. 学習段階と色">
                <dl className="guide-levels">
                  {LEVEL_COLORS.map((c, i) => (
                    <div key={i}>
                      <dt>
                        <i style={{ background: c }} />
                        {t(`level${i}` as any)}
                      </dt>
                      <dd>{t(`levelInfo${i}` as any)}</dd>
                    </div>
                  ))}
                </dl>
                <p className="muted small">区域の段階は名前と場所の低い方で決まります。{t('levelInfoNote')}</p>
                <p>
                  都道府県の習熟度は、その中の区域の段階の平均です。{tiers}
                </p>
              </Section>
            </>
          ) : (
            <>
              <p className="guide-lead">
                Kyōchi asks about each place again just as you’re about to forget it, which makes memories last. <b>FSRS</b> (the spaced-repetition algorithm also used by Anki) works out when, for each place,
                from your own answer history. You never rate answers yourself: grading is automatic.
              </p>

              <Section title="1. Two questions per place">
                <ul>
                  <li>
                    <b>Name</b>: a place is highlighted on the map and you give its name (multiple choice at first, typed later).
                  </li>
                  <li>
                    <b>Location</b>: you see a name and click that place on the map.
                  </li>
                </ul>
                <p>The two are separate cards with their own schedules. The location question starts once the name question has finished its practice steps, and its first time is guided (the general area is marked).</p>
              </Section>

              <Section title="2. How answers are graded">
                <table className="guide-grades">
                  <tbody>
                    <tr>
                      <th className="g-again">Again</th>
                      <td>Wrong, or “I don’t know”.</td>
                    </tr>
                    <tr>
                      <th className="g-hard">Hard</th>
                      <td>
                        Correct with help: a guided location question, or a typed miss that you then found among the options.
                      </td>
                    </tr>
                    <tr>
                      <th className="g-good">Good</th>
                      <td>Any other correct answer.</td>
                    </tr>
                  </tbody>
                </table>
                <p>How long you take to answer never affects the grade: a correct answer is Good however long you think about it.</p>
                <p>If a typed name is one character off, you get “Close!” and another try. It’s there to catch typos, so getting it right on that second try counts as Good, just like a first-try answer.</p>
                <p className="muted small">Undo (or Ctrl+Z) takes an answer back completely, as if it had never been given.</p>
              </Section>

              <Section title="3. First practice steps">
                <p>
                  A new place is introduced (name, reading, location) and then asked as multiple choice. Answer correctly and it comes back after {l2} minutes; get that right too and it leaves the practice steps for
                  reviews on later days. A wrong answer brings it back after {l1} minute.
                </p>
              </Section>

              <Section title="4. Three numbers behind every card (FSRS)">
                <dl className="guide-terms">
                  <dt>Stability</dt>
                  <dd>How strong the memory is: the number of days until your chance of recalling it falls to 90%. It grows with every successful review.</dd>
                  <dt>Recall probability</dt>
                  <dd>Your chance of remembering it right now. It falls as time passes since the last review, more slowly the higher the stability.</dd>
                  <dt>Difficulty</dt>
                  <dd>1–10. Mistakes raise it, correct answers lower it. The harder a place, the less its stability grows per review.</dd>
                </dl>
                <CurveFigure target={retention} ja={false} />
                <p>
                  The next review is the day the recall probability is expected to reach your <b>target recall</b> ({pct(retention)} here; default {pct(def)}). A higher target means shorter gaps and more reviews; a lower one
                  the opposite. Target recall and new places per day can be set per prefecture from the study screen.
                </p>
              </Section>

              <Section title="5. What each review does">
                <ul>
                  <li>
                    <b>Good</b>: stability grows a lot and the gap widens. It grows most when you had nearly forgotten (low recall probability).
                  </li>
                  <li>
                    <b>Hard</b>: it grows less, so the gap widens only a little.
                  </li>
                  <li>
                    <b>Again</b>: stability drops and the place is relearned after {relearn} minutes, then goes back to reviews.
                  </li>
                </ul>
                <p>
                  A place you had learned well (stability of {RECOVER_MIN_STABILITY} days or more) and then forgot restarts from {pct(RECOVER_SHARE)} of its best stability once relearned, so it recovers quickly. After a
                  long break (more than {DORMANT_FACTOR}× its scheduled gap and over {DORMANT_MIN_DAYS} days) it counts as truly forgotten and starts over.
                </p>
                <p>
                  However often you get a place right on the same day, only the first correct answer that day strengthens it (mistakes always count). Gaps of a few days or more are spread by about ±5% so places learned
                  together don’t all fall due on the same day.
                </p>
              </Section>

              <Section title="6. Question order">
                <ol>
                  <li>Practice steps that are due</li>
                  <li>Due reviews, lowest recall probability first</li>
                  <li>
                    New places, mixed in between reviews (at least {NEW_GAP} other questions between introductions, at most {MAX_IN_FLIGHT} places in their practice steps at once)
                  </li>
                </ol>
                <p>
                  New places are limited to {newPerDay} per prefecture per day by default. The numbers at the top show what’s left: today (new places) · learning · due. When a new study day starts (hour and time zone) is in Settings.
                </p>
                <p>
                  Once a place reaches “{t('level3')}”, its name question switches from multiple choice to typing. If you miss a typed answer the options appear, but a correct pick there is graded Hard.
                </p>
              </Section>

              <Section title="7. Extra practice (Keep practicing)">
                <p>Once today’s new places and due reviews are all done, the session is complete. “Keep practicing” lets you go on.</p>
                <ul>
                  <li>
                    <b>What comes up</b>: places that can still move up a stage today come first, the ones you’re closest to forgetting (lowest recall probability) first. When none are left, it practices the rest.
                  </li>
                  <li>
                    <b>It counts</b>: extra practice answers are real reviews and go into FSRS. A miss sends the place back to relearning; a correct answer can push its next review further out.
                  </li>
                  <li>
                    <b>Once a day</b>: a learned place (past its practice steps) is strengthened only by the first correct answer of the day, for its name and its location separately. Later correct answers that day are
                    counted but leave its memory strength and schedule alone, so drilling a place over and over can’t inflate its stage. Places still in their practice steps can always move on.
                  </li>
                  <li>
                    <b>Today’s progress cap</b>: during extra practice, the % next to the prefecture’s name at the top is the share of its places that can’t move up any more today. A prefecture that can’t improve any more today
                    (nothing due, no new places left) gets a ★ on its box. When the whole area reaches the cap you’re told so, and can still keep practicing.
                  </li>
                  <li>
                    <b>Studying all your active prefectures</b>: extra practice goes through them in the same order as the reviews, starting with those that can still improve.
                  </li>
                </ul>
              </Section>

              <Section title="8. Random study">
                <p>
                  Questions at random from places you have studied; places not introduced yet never come up. Places that can still move up today come first, and answers are recorded under each prefecture like any
                  other review. The ⚙ at the top holds its settings:
                </p>
                <ul>
                  <li>
                    <b>Map</b>: “All of Japan” shows the whole map of Japan and moves the view to each question’s prefecture when it changes; “Each prefecture” shows each question on its own prefecture’s map.
                  </li>
                  <li>
                    <b>From one prefecture</b>: how many questions in a row ({RANDOM_PER_PREF_RANGE[0]}–{RANDOM_PER_PREF_RANGE[1]}) come from one prefecture before it moves to another.
                  </li>
                  <li>
                    <b>Question formats</b>: multiple choice, typed and find-on-the-map can each be switched on or off (one always stays on). Naming a place is normally multiple choice or typed depending on how well you know it; with one of the two off, it is asked the other way. Places whose map skill you haven’t practiced yet don’t come up as find-on-the-map.
                  </li>
                  <li>
                    <b>Prefectures in the mix</b>: every prefecture you have reviewed at least once, each switched on or off with a click. Only those switched on come up (separate from your active prefectures).
                  </li>
                </ul>
              </Section>

              <Section title="9. Learning stages and colors">
                <dl className="guide-levels">
                  {LEVEL_COLORS.map((c, i) => (
                    <div key={i}>
                      <dt>
                        <i style={{ background: c }} />
                        {t(`level${i}` as any)}
                      </dt>
                      <dd>{t(`levelInfo${i}` as any)}</dd>
                    </div>
                  ))}
                </dl>
                <p className="muted small">A place’s stage is the lower of its name and location stages. {t('levelInfoNote')}</p>
                <p>A prefecture’s mastery is the average stage of its places. {tiers}</p>
              </Section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
