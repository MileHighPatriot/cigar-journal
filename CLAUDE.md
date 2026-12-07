# Cigar Journal

Kohlton's personal cigar journal: an offline-capable Home Screen web app (PWA) for logging smokes one-handed on his iPhone in the lounge, with a laptop layout for search, compare, and stats. Local-first: IndexedDB on each device is the source of truth. No backend in Phase 1.

**SPEC.md is the source of truth.** Read it before building. Build only Phase 1. Stop at the design checkpoint (SPEC section 16, step 4) and wait for Kohlton's OK on the look.

## Status

Phase 1 build in progress, one tab at a time at Kohlton's request (he looks at each before the next). Done: setup, shell and PWA, data layer, journal list, quick log, Cigars tab, Humidor tab, Settings and backup, Wishlist, Stats, Compare, full log. Every Phase 1 screen is built; what is left is the final acceptance pass in SPEC section 19 and Kohlton's phone checks. Since 2026-12-06 the app wears the instrument panel look (Design below); with it came touch ticks (`haptic.ts`), radar charts (`Radar.tsx`), smoke session mode (`#/log/:id/session`, which uses the timer and counter fields the log already had), and a Cmd+K command bar. Voice notes are not built: he chose to skip them and keep the no-third-party rule. SPEC section 23 lists what changed along the way. Since 2026-12-05 a smoke is scored on the 15 traits from his paper review book (`SHEET` in `src/domain/scoring.ts`: Presentation 15, Smoking character 23, Flavor 26, Overall impression 36), each given points by tapping a number, and the score is the points added up; older smokes were converted at open and kept the score they showed (SPEC section 23). The full log is three steps (Before you light, The smoke, The verdict), and flavors are picked once at the end ("What stood out", saved in `quickTags`). He does not want per-third flavor picking back. A smoke whose old 1 to 10 score he put back keeps it unless he taps "Grade it again". On 2026-12-07 he moved to a different lounge: the old Lounge list was emptied once at open (`clearOldLounge`), the Lounge tab and its add tools stay for the new list, the Picks tab is off the nav until he has a new list (its code and pool stay), and the Diamond Crown switch is gone. Since 2026-10-15 there is a Lounge tab: the sticks the lounge humidor stocks, split by strength, with a finder and flashcards. A lounge entry lives on the cigar record (`lounge`, SPEC section 4), not in a store of its own. Since 2026-10-16 the Cigars tab has a Select mode to add several sticks with one spot. The Lounge tab does not offer the old one-tap sheet add. A stick gets on the list only when he adds it. There is no lounge price field. Since 2026-11-12 there is a Picks tab (`#/picks`): 36 sticks from his own Lounge list (as of his 2026-10-27 backup, not the October sheet), four for each kind of guest (New, Sometimes, Experienced) at each strength, listed in `PICKS` in `src/domain/picks.ts` under the strength the catalog has on file. Each set of four runs cheapest to priciest by prices found online on 2026-11-12 (`online`). Each pick has four price taps ($ to $$$$) that set the cigar's `priceTier` and stamp `priceCheckedAt` (SPEC section 23). Since 2026-11-13 the picks are rechosen against review sites, no set of four has two sticks from one brand (his rule: per set, not per guest), and each pick has a "What to tell them" description (`story`, `leaf`, `taste`, `proof`), every fact web-sourced. `PICKS` is a pool of 240 (his whole Lounge list less 11 with no strength or no price) and `weekSet` deals each set a new four every Sunday from 2026-11-22, worked out from the date alone (nothing saved), keeping four brands and cheapest first, only from sticks still on the Lounge list; a stick added to the pool needs a sourced description and one guest. Since 2026-11-15 the Picks tab has a This week / Diamond Crown switch: Diamond Crown lists the five Diamond Crown lines (`DIAMOND_CROWN` in `src/domain/picks.ts`), fixed, not rotating (SPEC section 23). Since 2026-11-24 there is a Makers tab (`#/makers`): who owns each brand and which factory rolls it, built from the `factory` on each cigar plus researched owners and stories in `src/domain/makersData.ts` (SPEC section 23); it saves nothing, and every fact in it needs a source. Each lounge row has "Like this": the sheet's suggestions that are in the lounge, close matches by strength, and pairings.

The cigar list is researched: 4,176 cigars in 364 brands (3,665 from 2026-10-11, plus 511 added on 2026-12-06 in files `add-NNN.json` and `retail-NNN.json`), nearly all fact-checked against maker and retailer sites. Kohlton wants about 6,000. The big retailers block automated reading, so he saves their brand pages by hand into `~/project-support/cigar-journal-qa/retailer-pages/` and the scripts there (`retail_gap.py`, `retail_clean.py`, `integrate.py`) turn them into research batches (SPEC section 23). In `seed/research/`, a `found: false` entry never overrides a cigar's own research. The first 935 came from the lounge sheet and a general list; the rest were found by sweeping makers' catalogs and four retailers (SPEC section 23). The results live in `seed/research/` (`batch-NN.json`, `more-NNN.json`, `add-NNN.json`, and `retail-NNN.json`); fix a cigar there and run `npm run seed`, and bump `SEED_VERSION` in the script so devices pick it up. Flavor notes found in a second, notes-only pass (2026-10-13, 248 cigars) live in `seed/flavor-notes.json`; 446 cigars have no published notes and stay empty. Never fill a cigar detail from memory: a field with no source stays empty.

## Commands

- Dev server: `npm run dev` (port 5173, bound to the network)
- Build: `npm run build`
- Type-check: `npm run typecheck`
- Lint: `npm run lint` (`npx biome check --write .` applies safe fixes)
- Tests: `npm test`
- Preview the production build: `npm run preview` (port 4173)
- Regenerate the seed catalog: `npm run seed`
- Regenerate icons: `npm run icons`
- Sample data: open `#/dev` in the dev server (not in production builds)

## Addresses (each has its own separate data)

- Live, the real app: https://milehighpatriot.github.io/cigar-journal/ (live since 2026-10-10; each save updates it)
- Mac: http://localhost:5173 (dev), http://localhost:4173 (preview; offline and install checks happen here)
- Phone layout preview on home Wi-Fi: http://kohltons-macbook-pro.local:5173, or by IP from `ipconfig getifaddr en0`. Plain HTTP, so no offline or install there. Test data only.

## Rules

- **No commit and no push until Kohlton says "save".** Save = commit, push `main` to both GitHub and Cursor Origin (`git push origin main` covers both; check `git remote -v` first), confirm both with `git ls-remote`, confirm the Pages run finished, then one line back with the live address. Never force-push. If a push is rejected, stop and say so.
- The brief first said no remote and no deploy. Kohlton changed that in the interview on 2026-10-10: public GitHub repo, Cursor Origin copy, live on GitHub Pages. Pushing on "save" is the only deploy. Nothing else gets deployed anywhere.
- The repo is public. Never commit journal data, photos, backup files, the seed xlsx, tokens, or keys. The Supabase URL and anon key are public by design and live in repo variables and `.env.local`; the database password and any access token never go in the repo.
- Sync uses a Supabase project of its own. Never touch the Luper Ledger project (`wdinlqgnqaslnsunkxld`).
- Kohlton's real journal lives in the installed app. After the first deploy, any schema change needs a forward-only IndexedDB migration and a test. Never drop a store. Never auto-reload the app.
- Saves must reach IndexedDB in the same tick as the tap: no `await` between a user action and `putMany` (SPEC section 23 has the stress test that caught this).
- Never position or animate anything outside its own box, even inside an `overflow: hidden` parent. On a real iPhone that widened the page and shrank the whole app (SPEC section 23).
- Other sites share the `milehighpatriot.github.io` address. Only touch the `cigar-journal` database and caches this app created. No localStorage.
- **No em dashes in any visible UI text.** Copy is short, plain, and friendly.
- No analytics, trackers, or third-party requests at runtime. Fonts are self-hosted.
- Ask before installing anything system-wide (Homebrew, mkcert) or changing Mac settings. No accounts or sign-ups.
- Keep changes to what SPEC.md needs. No extra features, files, docs, or refactors. List ideas as follow-ups.
- Justify any new dependency in SPEC section 3 before adding it.

## Design

- Tokens: `src/styles/tokens.css`. Nothing else hard-codes a color, radius, or font.
- The finish (instrument panel, 2026-12-06, SPEC sections 12 and 23): graphite black with a faint grid, one ice-cyan accent (`--accent`) for what can be pressed or is selected, amber (`--bone`) for readouts only (scores, counts, charts). Panels are hairline boxes with a lit top-left corner. A short cyan rule sits under each title. No paintings, illustrations, or stock imagery: `LabelArt` and the lithographs are gone and he does not want them back (originals stay in `art/`). Ready is green (`--cedar`).
- Glow and gradients are allowed where they mean something (Log, a primary action, a selected chip, the active tab, a score, chart marks), always from a token and always on the element's own box. Motion is short and plays once. Nothing pulses, scans, or loops. Screens cross-fade with View Transitions (`aroundNav` in `src/App.tsx`); a save never waits on it.
- The logo (`Logo.tsx`, and `public/icon.svg` for the app icon): a crescent C and a cigar J on graphite, with a cyan band and an amber foot. After changing `public/icon.svg`, run `npm run icons`.
- Home (`#/`) is the front page; the journal list is at `#/journal`. Home leads with Log and the last smoke. The four counts sit under that.
- Dark only. Space Grotesk for titles, IBM Plex Mono for scores, counts, and panel labels, IBM Plex Sans for the rest. Tabular numbers for scores, dates, and counts.
- Tap targets at least 48 by 48 px. Tap scales and chips, never drag sliders. Primary actions in the bottom half on phone. The lit Log button in the middle of the tab bar is that action. The phone bar is Home, Journal, Log, Cigars, Lounge, More; the other six tabs open from More, Makers first (Picks is put away since 2026-12-05).
- The wrapper rail belongs on smoke cards only.
- Loading, drawing, and searching must never save a record: a seed cigar counts as untouched only while `updatedAt === createdAt`. Search text is cached in memory only (`src/domain/searchIndex.ts`).
- Run the dev or preview server with sync off unless testing sync on purpose: `VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run dev`.
- The score gauge, charts, and wrapper and flavor dots stay. No stock photos. Honor reduced motion. Nothing loops.
- The "avoid" list in SPEC section 12 is binding.

## Verify before calling anything done

1. Build, type-check, lint, and tests all pass (commands above, once they exist).
2. Run the acceptance checks in SPEC section 19 for real and report each result.
3. Screenshots go in `./screenshots/` as `<width>-<screen>.png` at 375, 768, and 1440 px. At each width: no console errors and no sideways scroll.
4. Em dash check: `grep -rn "—" src index.html public` finds nothing.
5. Offline check: build, preview at localhost:4173, load once, stop the server, reload. The journal and photos still show.
6. Hand Kohlton the phone checks from SPEC section 19 (install, camera, HEIC, offline, backup, timer).

## Report format

SPEC section 20. Outcome first. Plain words. Brief.
