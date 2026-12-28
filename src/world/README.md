# World mode

Learning the countries of the six continents, kept apart from the Japanese mode.

- **Progress** lives in its own IndexedDB database, `kyouchi-world` (`store.ts`, `progress.ts`). It isn't part of
  the desktop progress file, tiers, milestones or the friend feed. An exported file holds it as `world` (`backup` /
  `restore`); importing a file without it leaves it alone.
- **Cloud sync** (`sync.ts`, `cloud.ts`) runs after the main sync, into `users/{uid}/world`, a collection of its own. The
  existing Firestore rules cover it. "Erase progress" in Settings erases it too, on every device.
- **Places** live in their own `AtlasDB` (`data.ts`), loaded only when world mode is opened.
- Map, question picker, scheduling and statistics functions are the main mode's, used as they are.
- **Continents stand in for prefectures.** Nothing chosen = the whole world: a `Course` over every continent, each with its
  own daily allowance. A continent can have its own review settings (`prefReview`, keyed by continent) and be set aside
  (`worldOff`). Without settings of its own it follows the main mode's defaults.

- **Three kinds of session** (`SessionMode`): the course, random study on each continent's map, and "Whole world", random
  study on the single world map. Reviews and time always count for the country's own continent.
  The last two share the settings behind the cog at the top (`RandomMenu.tsx`: map, questions in a row, formats,
  continents), kept apart from the main mode's (`worldPerContinent`, `worldRandomOff`, `worldFormatsOff`).
- **Typed names** (`answer.ts`) ignore accents, punctuation and capitals. With `worldSpelling` on, a misspelling that can
  only mean the right country counts as correct too.

## Map data

`node scripts/world/build-world.mjs` builds `public/data/world`. `names.mjs` holds the names and decides which countries
are asked and on which continent. Each continent is stored already projected (equal-area) as flat "map degrees" of 500 km,
so labels and boxes are not real longitudes and latitudes.

**Projection** (`worldProjection`): equal-area by default. For Mercator, `loadMap` turns the same data back into real
coordinates in the app (`projection.ts`, `toMercator`); there are no extra files. A map's own labels, boxes and groups are
in its `PlacedMap`, and distances on it go through `kmPerUnit`, `moved` and `circleKm`.

`world.json` / `world.topo.json` hold every country on one map (Equal Earth projection), shown on the progress screen and
in Whole world study. Its labels and boxes differ from the continents', so it has a database of its own (`loadWholeDb`).

**Tiny countries** (`tiny`: under 1000 km², or under 6000 km² without a land neighbor) work like Tokyo's islands: true place,
a circle to see and tap, a ring in name questions, and the setting `worldTiny` to leave them out. Where many lie close
together (`groups` in the build script: Europe's microstates, the Lesser Antilles) the map moves to the group.

## Removing world mode

Delete `src/world`, `scripts/world` and `public/data/world`, then remove what the type checker reports:

- `app/App.tsx`: the `WorldRoute` block, `keepWorld`, and `world` in `Nav` (active tab, `inWorld`, back button, name in the bar)
- `app/studyIndicator.ts`: `name` and `capNote` (and the `world` class in `Nav`)
- `app/context.tsx`: the `world` route
- `views/StudyView.tsx`: `<WorldSwitch />` · `views/StatsView.tsx`: `<WorldStatsButton />`
- `views/SettingsView.tsx`: the world mode group · `settings/settings.ts`: `worldMode`, `worldTiny`, `worldOff`, `worldSpelling`, `worldProjection`
- `views/SettingsView.tsx`: `worldStore.erase()`, `backup()`, `restore()` and `resyncAll()` · `sync/sync.ts`: the world step in `syncNow` and `eraseCloudProgress`

`Ctx` in `context.tsx` and a few parts of `StatsView.tsx` are exported for world mode; those exports are harmless.
