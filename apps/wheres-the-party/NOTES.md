# Where's the Party: notes

Pick the week you're free and see which U.S. destinations will be packed with people your age, and why. Tap Interested, Planning or Going, and drop a pin roughly where you'd stay; pins add up to a heat map of each town. The owner asked for it on 2026-12-15 as a proof of concept. "Where's the Party" is a working name; bundle id `com.gamequarry.wherestheparty` (change it before the app record is created if the name changes).

Owner decisions (2026-12-15): proof of concept first, nothing sold (Pro decided later); as hands-off as possible to run, mostly on the phone; the shared backend is Firebase on the Blaze plan (chosen over Supabase, whose free projects pause after a quiet week); a pin-drop stay heat map is wanted; no small-group suppression of demographics, but a cell needs 3 pins before others see it (a safety rule: one pin is one person's hotel). Keep it simple: four screens. The full product and technical plan is a document in the owner's project.

## Art direction: a beach-town night out

- **Warm sand and deep navy by day** (`#F6F1E7`, ink `#14213D`), **the night sky after dark** (`#0D1426`).
- **Heat is the only loud colour**, a ramp: coral `#E2502F` for Packed, amber `#E9962B` for Busy, sea-green `#2C8C7E` for Some buzz. Coral also marks your own answer.
- **Lettering.** Bricolage Grotesque 800 and 700 (SIL Open Font License) for headings and stamps; the system font for everything you read.
- **Motif: the tide chart.** The week strip is a row of bars, one per week, as tall as the week is lively, so the season reads at a glance: the spring-break swell in March, festival spikes, the summer plateau. The icon is three of those bars rising, the tallest ending in a pin point.
- **Honesty marks.** Every reason carries a "Confirmed" stamp (solid border) or "Usual pattern" (dashed), and a source link where there is one.

Must not share a visible template with the other studio apps (guideline 4.3). Plumbing is Plaintown's; the look is its own.

## How it works

- **Weeks** run Saturday to Friday over the season Feb 6 to Aug 28, 2027 (`src/domain/weeks.ts`).
- **Ranking** (`src/domain/rank.ts`): an event or holiday that touches the week counts in full; a season counts by its share of the week; usual patterns count 0.9 of a confirmed date; the strongest reason sets the score and each extra adds a quarter. Tiers: Packed >= 4.5, Busy >= 2.7, else Some buzz. Filters: Everything, Spring break, Festivals, Nightlife, Big games.
- **Curated data** in `src/data/*.json`: 30 destinations, 58 periods (13 confirmed with a source), editorial "popular areas" for 12 towns. Checked by `dataset.test.ts` (confirmed dates must cite a real source).
- **Intents and pins** live in one JSON document on the phone (`src/domain/doc.ts`). A pin is stored only as a geohash-6 cell (about 1.2 km by 0.6 km).
- **Stay map**: Apple Maps through `expo-maps` (circles for popular areas, polygons for heat cells) on the iPhone; Leaflet over OpenStreetMap on the web preview.

## Community backend (not connected yet)

`src/community/index.ts` is the one seam. Plan: Firebase Anonymous Auth + App Check (App Attest) + Firestore (`intents/{dest}_{week}_{uid}` private, `summaries/{dest}_{week}` public with counts and cells of 3+ pins) + two Cloud Functions that roll intents up. Needs the owner to create the Firebase project on the Blaze plan. Until then the app shows only the person's own answer and pin, and the privacy label can stay "Data Not Collected".

## Not built yet (next)

- School break calendars (spring-break weeks for the ~150 largest schools) as a ranking signal.
- A weekly GitHub Actions job pulling Ticketmaster events per destination (as Plaintown's feeds job does) and publishing the dataset so it can change without an app update.
- Firebase community counts and the shared heat map.
- Store listing draft, critic review, second round of polish.

## QA

- 29 unit tests (weeks, ranking, geohash, heat floor, the phone document, dataset checks). Lint and typecheck clean. Web and iPhone bundle exports build.
- `e2e/run.cjs`: 17 checks at 393 and 320 wide and in dark mode (welcome and 18+, week strip, filters, empty state, destination page, Going, pin drop, save, Saved, reload, erase), no console errors. Screenshots reviewed by eye; no critic pass yet.

## Owner actions

1. **Create the app record** in App Store Connect (Apps > + > New App): iOS, name "Where's the Party" (or another; it can change later), bundle id `com.gamequarry.wherestheparty` (register it under Certificates, Identifiers & Profiles first if it isn't offered), SKU `wherestheparty`. Then tell Claude, who adds `testflight-request.json` to start the first upload.
2. **Later, for shared counts:** create a Firebase project on the Blaze plan (a card on file; expected cost $0 at test scale) and add an iOS app with the bundle id above. Claude will give exact steps when it's time.
