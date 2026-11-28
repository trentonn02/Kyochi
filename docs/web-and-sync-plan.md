# Web version + progress sync — agreed plan (2026-11-28)

Status: **item 1 done (2026-11-28)** — live at https://trentonn02.github.io/Kyouchi/ via
`.github/workflows/pages.yml` (runs on every `v*` tag pushed by release.ps1, or manually; the
`github-pages` environment allows branch `main` + tags `v*`).
**Items 2–5 implemented in 1.3.0** — Firebase project `kyouchi` (config in src/sync/firebase.ts),
code in `src/sync/` (sync.ts = state/triggers, engine.ts = Firestore pull/merge/push, merge.ts = tested rules,
desktopAuth.ts + DesktopLoginPage.tsx + src-tauri auth_listen = desktop sign-in via system browser).
Security rules: `firestore.rules` (pasted into the console by the user). Item 6 = user testing.
Notes: only notes (`note:*`) and settings sync from meta; screen-dependent settings stay local
(LOCAL_ONLY_SETTINGS); "erase progress" while signed in erases the cloud and sets users/{uid}.resetAt so
other devices erase too.

**Phones (1.3.1):** chose an installable web app (PWA) over a Tauri Android APK — public/manifest.webmanifest +
public/icons/, Settings → "アプリとしてインストール" (src/app/install.ts, beforeinstallprompt), phone/touch CSS at
the end of src/styles/views.css, portrait camera framing in JapanRelief (computeHome). An APK would need the
Android SDK/JDK, a different sign-in flow and manual APK updates; it can reuse this layout work later.

## Decisions
- **Web version:** host the existing Vite build on **GitHub Pages** (repo `trentonn02/Kyouchi` is public).
  URL will be `https://trentonn02.github.io/Kyouchi/`. Add a GitHub Actions workflow so publishing a
  release (scripts/release.ps1) also deploys the site. Pages must be enabled (Settings → Pages → Source:
  GitHub Actions — can be done with `gh api`). `vite.config.ts` already uses `base: './'` and hash routing.
- **Sync backend: Firebase (Firestore + Firebase Auth, free Spark plan)** — chosen over Google Drive because
  more users are possible later: no tester list / "unverified app" review, no later migration, never pauses
  (unlike Supabase free tier), scales pay-as-you-go. Sign-in: Google (optionally email link).
- **Local-first:** IndexedDB stays the primary store; the app works offline; Firestore is the sync copy.
  Sync on start, after each session, every few minutes; catch up after being offline.

## Data model / merge rules (per user, `users/{uid}/…`, security rules: only own data)
| Data | Stored as | Conflict rule |
|---|---|---|
| Review cards (FSRS state per unit+direction) | one doc per card | most recent `lastReview` wins |
| Review log | one doc per day (append) | union; de-duplicate by (cardId, ts) |
| Study time (`meta: studyTime`) | per device, per day + prefecture | sum across devices (never double-counted) |
| Notes (`meta: note:<code>`), settings | one doc each | most recent edit wins |

## Work items
1. GitHub Pages deploy workflow (+ hook into release script). ~1 h.
2. Firebase: user creates project at console.firebase.google.com, enables Google sign-in, adds the
   Pages domain to authorized domains, sends the web config snippet (public, not a secret).
3. Sync module (src/sync/): auth UI in Settings, pull/merge/push, offline queue, Firestore rules.
4. Desktop (Tauri) sign-in: hand off to the system browser and return the credential to the app
   (`signInWithCredential`); the in-webview popup is not reliable.
5. First-time migration: upload existing local progress after sign-in (merge, not overwrite).
6. Test with two devices (web + desktop) side by side.
