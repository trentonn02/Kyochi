# Fun-fact curation guide

Kyouchi shows one fun fact after every quiz answer. The automated layer (official 文化庁 records, Wikidata
heritage/landmarks, birthplaces) is accurate but formulaic. Curated facts are where the game teaches something
memorable. This guide is for anyone — human or agent — writing curated facts.

## Pipeline

```
node scripts/curation-brief.mjs <pref>                 # → data/work/briefs/<pref>-pN.md
# write facts → data/curated/<pref>-pN.json
node scripts/verify-facts.mjs --curated-only --file <pref>-pN.json   # check just your file
node scripts/verify-facts.mjs --no-fetch && node scripts/build-facts.mjs && node scripts/facts-report.mjs
```

(On this machine Node is `tools\node\node.exe`.) Only facts that pass `verify-facts.mjs` and are marked
`"verified": true` ship. Nothing else in the repo needs to change to add facts.

## What makes a good fact

Teach something specific that sets the place apart:

- a landmark and *what is distinctive about it* (not just that it exists)
- local food, produce, crafts, industries — and why they come from here
- festivals and customs, with what actually happens
- history: events, people, how the town came to be
- unusual nature: geology, wildlife, plants, records ("the only place where…")
- famous people *associated* with the place, filming locations, curiosities

Avoid: population, area, administrative status, "a town rich in nature", anything that would be true of hundreds
of places, and anything already in the brief's "Existing facts".

Spread a municipality's facts across categories (nature, history, food, culture…) instead of five facts about one temple.

### Targets (the brief states one per unit)

- major destinations: 8–15 · ordinary cities/towns: 4–8 · small or sparse places: **1–2 is fine**
- Fewer good facts beat more weak ones. Never pad. Never invent.

## Writing

- **Your own words.** Do not copy sentences from the source; summarise the facts it states. Japanese ≤ 160
  characters, English ≤ 320. One or two sentences each.
- Japanese and English say the same thing. Use the official/standard Japanese names; use the romanisation the
  source uses for English names where it gives one.
- **Numbers must appear in the source exactly as digits** (the checker looks for them). If the source says
  明治10年, write 明治10年 — don't convert to 1877 unless the source also gives 1877. Commas don't matter.
- Text in 「」 must appear verbatim in the source. Don't put paraphrases in 「」.
- Hedge where the source hedges (「〜と言われています」 → "is said to").

## Location — the most common error

JTA entries carry the address of the **tourism board that wrote them**, which is often not where the subject is
(e.g. the 弟子屈町 park office wrote the texts about 阿寒湖, which is in 釧路市). Before assigning a fact to a
municipality, confirm the subject is actually located there:

- If the fact is about a specific place/thing, set `"about"` to a Wikidata QID from the brief's
  "Wikidata items located here" list of **that** municipality. The checker confirms it.
- If the fact is about the municipality as a whole (its history, its food) and the source is that municipality's
  own text, set `"locationNote"` saying so, e.g. `"official site of 〇〇町"`.
- If you can't confirm the location, don't write the fact.
- A designated-city ward (e.g. 札幌市中央区) can take facts about places inside it; facts about the city as a
  whole go to the city code (e.g. 01100).

## Sources

In order of preference: municipal government sites (`*.lg.jp`, `city.*.jp`, `town.*.jp`, `vill.*.jp`) →
official tourism associations → prefectural tourism organisations → national agencies (文化庁, 観光庁, 環境省…)
and the JTA Sightseeing Database → museums/academic institutions → established publications.

Not acceptable: Wikipedia and its mirrors, blogs, social media, review/booking sites (tripadvisor, jalan,
tabelog…), AI-generated pages.

- Cite the exact page that supports the claim — one you actually read. Never guess a URL.
- JTA entries: `https://www.mlit.go.jp/tagengo-db/<ID>.html`, source name `観光庁 地域観光資源の多言語解説文データベース`.
- Put corroborating pages in `more`. Unusual or surprising claims ("only", "largest", "first") should have two sources
  or use the source's own hedging.
- Licensing: we never reproduce source text, only facts in our own words with a citation. Don't copy images or long
  quotations.

## File format — `data/curated/<pref>-pN.json`

```json
{
  "01204": [
    {
      "id": "01204-seventh-division",
      "title": { "ja": "第七師団と旭川", "en": "The 7th Division" },
      "ja": "1901年に陸軍第七師団が札幌から移ってきたことで、旭川は急速に発展しました。",
      "en": "Asahikawa boomed after the Imperial Army's 7th Division moved here from Sapporo in 1901.",
      "category": "history",
      "period": { "ja": "1901年", "en": "1901" },
      "sourceName": "観光庁 地域観光資源の多言語解説文データベース",
      "sourceUrl": "https://www.mlit.go.jp/tagengo-db/R6-00279.html",
      "more": [],
      "about": null,
      "locationNote": "JTA text about the city itself, written by the city's DMO",
      "verified": true
    }
  ]
}
```

- `id`: `<code>-<short-slug>`, unique.
- `category`: one of `landmark history nature festival food craft people culture architecture record geography`.
- `period` (optional): the relevant date/era, bilingual.
- `covers` (optional): Wikidata QIDs whose automatic fact this one replaces (`about` is covered automatically).
- `verified`: `true` only after you re-read the claim against the cited source.
