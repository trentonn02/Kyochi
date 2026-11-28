# 郷知 Kyouchi

An interactive atlas for memorising the municipalities of Japan: a 3D relief map of the country, accurate
prefecture maps, two kinds of quiz questions, and an FSRS-based spaced-repetition system that persists across sessions.

## Running

Node.js and Git are bundled portably in `tools/node` and `tools/git` (this machine had neither installed; `tools/` is not committed).

```powershell
$env:Path = "$PWD\tools\node;$PWD\tools\git\cmd;$env:Path"
npm run dev        # http://localhost:5173
npm test           # unit tests (SRS, planner against the real data, furigana)
npm run build      # production build in dist/ (works offline after first load via a service worker)
```

## Desktop app (Tauri, Windows)

The same web app wrapped in a native window (WebView2) with a Windows installer. Building needs Rust
(`rustup`, stable MSVC toolchain) and Visual Studio Build Tools with the C++ workload; users of the installer need neither.

```powershell
.\scripts\desktop-dev.ps1          # desktop window in dev mode (live reload)
$env:Path = "$PWD\tools\node;$env:USERPROFILE\.cargo\bin;$env:Path"
npx tauri build                    # → src-tauri\target\release\bundle\nsis\Kyouchi_<version>_x64-setup.exe
```

* `src-tauri/` holds the shell (`src/lib.rs`), config (`tauri.conf.json`, identifier `app.kyouchi.desktop`) and icons (generated from `icons/source.svg` with `npx tauri icon`).
* **Progress file**: IndexedDB stays the live store, and after every change the full export is written (debounced, atomically) to `%APPDATA%\app.kyouchi.desktop\progress.json` (previous copy: `progress.prev.json`). On start, if IndexedDB is empty (fresh install / cleared WebView data) the app restores from that file. Settings → Data shows the path with *Open folder* / *Save now*. See `src/desktop/desktop.ts`.
* Browser progress does not carry over automatically: Export in the browser version, Import in the desktop app.
* The installer is per-user (no admin) and unsigned, so Windows SmartScreen shows "unknown publisher" on first run (More info → Run anyway).

## Data pipeline (all reproducible)

| Step | Command | Source |
|---|---|---|
| Boundaries → entity DB + topologies | `npm run data:geo` | 国土数値情報 行政区域データ **N03-20260101** (MLIT), the authoritative source |
| Validation report | `npm run data:validate` → `data/validation-report.md` | — |
| Elevation | `npm run data:dem` | 国土地理院 標高タイル (dem_png, z8), resampled to 1 km |
| Readings | `python scripts/read_xlsx.py` | 総務省 全国地方公共団体コード (R6.1.1) |
| English names & facts | `npm run data:facts` | Wikidata (CC0) + facts derived from N03 |

`data/raw/` holds the untouched source files; nothing there is modified.

### Data model

* Identity is always the official **行政区域コード** (5-digit; the 6-digit 団体コード with check digit is kept too). Names are never keys — 27 names are shared between units (e.g. four 池田町), and the validation report lists them all.
* All polygons with the same code are one MultiPolygon. Every renderer (3D, prefecture, statistics) highlights and selects by code, so islands always behave as part of their unit.
* Kinds: `city`, `designated-city` (20, an aggregate of its wards), `town`, `village`, `special-ward` (東京23区, municipality level), `city-ward` (171 行政区, with `parent` → designated city; never counted as municipalities), `unassigned` (所属未定地, drawn hatched, not a learning unit).
* 郡 is stored as metadata (`gun`) on 923 towns/villages, ready for a future 郡 mode.
* Counts validated: 47 prefectures (1都1道2府43県); 792 市 + 743 町 + 183 村 = **1,718 市町村** + 23 特別区; the six 北方領土 villages are flagged separately (excluded from quizzes by default, toggle in Settings).

### Simplification and islands

Two topology-preserving levels are generated with mapshaper: ~250 m (national overview, 3D map, statistics) and ~15 m (prefecture maps, lazy-loaded per prefecture). Polygons are exploded before simplification so every islet survives, and a repair step re-inserts any tiny enclave absorbed by simplification. `validate.mjs` checks that **all 125,130 source polygons** are still represented by their own code (within 40 m detailed / 400 m overview) and that ring winding is correct.

## Learning system

* **Recognition** (location → name, 4 options) and **locating** (name → click the map) are separate FSRS cards with separate histories.
* A new unit is introduced (location, name, reading, category) and then asked as a 4-option question. Map questions are only scheduled after recognition has graduated from the learning steps, and the first one is guided (hint circle, graded at most "Hard").
* Scheduler: FSRS-5 memory model (default parameters) with Anki-style learning steps (1 min, 10 min) and relearning (10 min); target retention is configurable. Wrong answers return within minutes; intervals grow with demonstrated stability.
* Mastery levels (map colours): white → light yellow → pale yellow-green → lime → pastel green → deeper green. Level 5 requires stability ≥ 30 days **in both directions** and current recall ≥ 85%.
* Distractors: same kind (so 「何市」 shows four 市), neighbours preferred, then the same prefecture; no two options share a name; ambiguous names show their prefecture.
* Progress is stored in IndexedDB (cards, review log, daily snapshots) and can be exported/imported as JSON in Settings.

## Typed answers, sounds, themes (v1.1)

* **Typed answers**: once a unit's *recognition* card reaches the first green tier (FSRS stability ≥ 3 days, `TYPED_THRESHOLD` in `src/quiz/planner.ts`), its "location → name" questions ask you to type the name instead of choosing from four. Kanji (with/without 市町村区, glyph variants like 檮/梼), kana (hiragana/katakana, ー) and romaji (Hepburn or Kunrei, long vowels optional, "-shi"/" City" optional) are accepted — see `src/quiz/answer.ts` and its tests.
* **惜しい！**: an answer exactly one kana (or one kanji) off gets a second try; correct on the second try is graded "Hard", a second miss is graded wrong. Unrelated answers are graded wrong immediately.
* **Sounds**: soft synthesized bells (Web Audio, no files), unlocked on the first click/keypress; on/off and volume in Settings.
* **Themes**: six presets (和紙, 藍染, 桜, 抹茶, 墨 dark, 瑞穂) plus per-colour customisation with a live contrast check. Every CSS token is derived from 8 base colours (`src/theme/theme.ts`).
* **Lush Menu** (Settings → 外観 / Appearance, or the 外観 panel on the main map): an independent toggle, works with any theme. The main-menu map gets greener islands and an animated ocean covering the whole background (one plane driven by a coast-distance field, fading into the horizon colour). Only the main menu is affected.
* **Island thickness** (default 5 km = half of the previous fixed 10 km) and **terrain exaggeration** (default ×5) are independent settings with live updates: surface = thickness + elevation × exaggeration.
* **3D camera**: left-drag rotates (any azimuth, from straight down to just above the horizon), middle-drag pans like grabbing the map (browser autoscroll suppressed; right-drag also pans), wheel zooms toward the cursor. The camera always stays at least 25 km above whatever is below it (terrain, sea or table) and can never go underneath the map. Settings saved by older versions are migrated (old default exaggeration → ×5; the former 'lush' theme preset → Lush Menu on + 瑞穂 colours).
* **Side panel width**: Settings → 表示サイズ (300–600 px); panel content scales with it.
* **Map labels**: every name is placed at every zoom level (screen-space layout with offsets and leader lines; font size adapts to available space).
* **Zoom fix**: the prefecture map's zoom state is no longer reset by hover re-renders, and selecting a unit only pans (never zooms out).

## Known limitations

* **Elevation resolution**: the relief uses z8 GSI tiles resampled to 1 km, so peaks are smoothed (max ≈ 3,520 m vs. Fuji's 3,776 m). Coastlines on the 3D model come from an 0.8 km ID texture; walls are skipped for islets under ~1.5 km² (they still appear on the surface).
* **National statistics map** frames 122.8°E–146°E: 南鳥島 and 沖ノ鳥島 (both part of 小笠原村, coloured with it) are outside that frame; they appear in the Tokyo prefecture map insets.
* **Areas** are computed from the N03 polygons (approximate), not the official 国土地理院 面積調.
* **Readings** come from the R6.1.1 総務省 list; one glyph variant is noted (`data/readings-overrides.json`: 檮原町/梼原町). Long-vowel ー display is a pronunciation aid and is approximate across morpheme boundaries.
* **Facts**: 10,810 facts. Dataset facts (area rank, islands, 郡, neighbours, wards) are derived from N03; Wikidata facts (population, people born there, notable places, twin cities, highest point) link to their Wikidata item and are labelled as community-sourced. No hand-written facts were added — `data/facts-curated.json` is the place for verified ones (with source URLs). 7 units have only dataset facts.
* English names come from Wikidata labels (1,917 units) with Hepburn fallback (8).
