# World mode

Learning the countries of a continent, kept apart from the Japanese mode. Africa is the first continent.

- **Progress** lives in its own IndexedDB database, `kyouchi-world` (`progress.ts`). It isn't part of cloud sync, backups,
  the desktop progress file, tiers, milestones or the friend feed.
- **Places** live in their own `AtlasDB` (`data.ts`), loaded only when world mode is opened.
- Map, question picker, scheduling and statistics functions are the main mode's, used as they are.
- Limits: new countries per day and target retention are the main mode's defaults, counted per continent.

## Adding a continent

1. Add it to `CONTINENTS` in `scripts/world/build-world.mjs` and its names to `scripts/world/names.mjs`; run the script.
2. Set `ready: true` in `data.ts` and add its subregions' Japanese names in `strings.ts`.

## Removing world mode

Delete `src/world`, `scripts/world` and `public/data/world`, then remove what the type checker reports:

- `app/App.tsx`: the `WorldRoute` line, and `world` in `Nav` (active tab, back button)
- `app/context.tsx`: the `world` route
- `views/StudyView.tsx`: `<WorldSwitch />` · `views/StatsView.tsx`: `<WorldStatsButton />`
- `views/SettingsView.tsx`: the world mode group · `settings/settings.ts`: `worldMode`

`Ctx` in `context.tsx` and a few parts of `StatsView.tsx` are exported for world mode; those exports are harmless.
