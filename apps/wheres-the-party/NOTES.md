# Where's the Party: notes

Pick the week you're free and see which U.S. destinations will be packed with people your age, and why. Tap Interested, Planning or Going, and drop a pin roughly where you'd stay; pins add up to a heat map of each town. The owner asked for it on 2026-12-15 as a proof of concept. "Where's the Party" is a working name; bundle id `com.gamequarry.wherestheparty` (change it before the app record is created if the name changes).

Owner decisions (2026-12-15): proof of concept first, nothing sold (Pro decided later); as hands-off as possible to run, mostly on the phone; the shared backend is Firebase on the Blaze plan (chosen over Supabase, whose free projects pause after a quiet week); a pin-drop stay heat map is wanted; no small-group suppression of demographics, but a cell needs 3 pins before others see it (a safety rule: one pin is one person's hotel). Keep it simple. The full product and technical plan is a document in the owner's project.

## Art direction: a beach-town night out

- **Warm sand and deep navy by day** (`#F6F1E7`, ink `#14213D`), **the night sky after dark** (`#0D1426`).
- **Heat is the only loud colour**, a ramp: coral `#E2502F` for Packed, amber `#E9962B` for Busy, sea-green `#2C8C7E` for Some buzz. Coral also marks your own answer.
- **Lettering.** Bricolage Grotesque 800 and 700 (SIL Open Font License) for headings and stamps; the system font for everything you read.
- **Motif: the tide chart.** Every day in the date picker carries a short bar in its heat colour, so the season reads at a glance: the spring-break swell in March, festival spikes, the summer plateau. The icon is three bars rising, the tallest ending in a pin point.
- **Honesty marks.** Every reason carries a "Confirmed" stamp (solid border) or "Usual pattern" (dashed), and a source link where there is one.

Must not share a visible template with the other studio apps (guideline 4.3). Plumbing is Plaintown's; the look is its own.

## Layout: map first (owner feedback 2026-12-15)

The owner found the first list-and-week-strip build generic and asked for something closer to a booking app: open on a map, change the dates and the map changes, pick dates like a flight search.

- **Home is a full-screen map** of the country. The best places for your dates carry a name pill in their heat colour (at most 8, and none sitting on a better one: `src/domain/labels.ts`); the rest are dots. On top: a "When" pill with your dates and nights, a bookmark button for Saved, and the filter chips. At the bottom: a row of swipeable cards in rank order. Swiping a card flies the map to it; tapping a pin scrolls to its card.
- **When** is a calendar (Feb to Aug 2027) like a flight search: tap a first day, then a last day; each day shows a bar for how busy it is. "Show places" re-ranks the map for that range (`rankRange`).
- **A place** opens with its stay map as a hero, round back and save buttons on it, and "Drop my pin" on the map itself; the reasons, your answer and later events sit on a sheet below.
- **Saved** and **About** are pushed screens; there are no tabs.
- Answers and pins are still kept per week: the week your trip starts in.
- The web preview's map tiles (CARTO light and dark) are a stand-in. On the iPhone this is Apple Maps through `expo-maps`, which only changes the tiles, not the layout.

## Trip reminders (owner idea 2026-12-15)

One gentle nudge per marked trip, a month before it starts (a week before if marked later), worded by your answer ("Still interested?", "Still planning on it?", or a pin prompt for Going). Local notifications only (`src/domain/reminders.ts`, `src/platform/notify.ts`); permission is asked the first time you mark a trip; one switch in About turns them off. Tapping one opens the trip.

Copy rule from the owner: keep it short. One line, not three; don't explain what the screen already shows.

## Schools on spring break (owner idea 2026-12-16)

A college spring break reason lists the schools off for at least 3 days of your dates (or all of a shorter trip), e.g. "16 schools off: Florida, Illinois, ... +11 more"; tap for all. 36 schools' 2027 breaks in `src/data/schools.json`, from a roundup that cites each registrar (source `spring-break-schools-2027`). Next: more schools, and letting the count raise a beach's spring-break score.

## Polish round (owner ask 2026-12-16: "make it launch-ready")

From the owner's iPhone recording plus a fresh-eyes critic (verdict "almost"): top 8 places carry their rank as numbered pins matching the cards ("1 of 14"); other places are small dots (circles, not Apple balloons); cards lead with rank, name, tier and the key reason ("College spring break · 16 schools off"); first run asks "When are you free?" and starts on the spring break peak (Mar 13-19); the picker opens on your month and only Busy/Packed days get bars; place pages have Share, a real pin for your spot (bed icon) and a segmented Interested/Planning/Going; welcome shows the app's name, icon and a live top-3 example; large titles on Saved and About. Left from the critic: overlapping pins in Florida (clustering), SF Pro body text.

## Launch look (owner ask 2026-12-18: "copy Airbnb, get it to a launch-ready free app")

Explore is now laid out like a stays app: a search pill with your dates, kind-of-trip tabs with icons and an underline, and the ranked places as big listings (cover, heat badge, heart to save, name, reason, "16 schools on break"). A floating Map button swaps to the map with numbered pins and cards; List swaps back. Place pages open on the cover, keep the stay map further down in a rounded card, and have a sticky bottom bar (dates, nights, heat, "Are you going?" or your answer). Saved shows trips with cover thumbnails and hearted places as a grid. Welcome fans out three covers.

Covers are drawn, not photos: flat travel-poster scenes (beach, city, desert, lake, forest) in src/ui/Cover.tsx, with time of day and details seeded by the place id, plus landmarks per place (high-rises, piers, lifeguard stands, bridges, islands). Licensed photos were tried first: Wikimedia is blocked from the build workspace, so licences and images couldn't be checked, and a drawn set needs no network or credits. Real photos can come later if the owner wants them.

Critic (verdict "almost") also flagged: no tab bar (Saved is the heart button), calendar day underlines are dense in March, overlapping Florida pins. Left for later.

## Where I'd stay: one tap, one circle (owner 2026-12-18)

The owner found dropping pins clunky and rejected any sizing control ("more choice; keep it low friction"). Now: tap the stay map once and your spot is a fixed circle about half a mile across (AREA_RADIUS 800 m); tap again to move it. No mode, no button, no sizes, so nobody can cover the map. Everyone else's spots render as five faint rings each that blend into a soft heat glow (still only cells with 3+ people). Judge every feature for friction before adding a choice.

Tap bug (owner recording, build 8): expo-maps on iOS 18+ sends a tap that lands inside any drawn circle to onCircleClick (with only the circle's middle), never onMapClick, so the glow and area circles swallowed most taps. Fix: your own circle is an outline polyline (taps inside it are map taps); a tap on a glow or popular area moves your spot to that circle's middle; heat rings are listed smallest first so the nearest spot wins.

## Vacation spots only (owner call 2026-12-18)

The owner wants a simple app for finding vacation spots by how busy they are, not an events app. Explore tabs are now kinds of place (All, Beaches, Cities, Lakes, Desert) instead of Spring break / Festivals / Nightlife / Big games. Event-only places were removed (Indio, Rothbury, Indianapolis, Louisville, Milwaukee): 25 places left. Events like Mardi Gras or SXSW stay only as the reason a spot is busy.

## Cold start and the sample crowd (owner ask 2026-12-18)

The app is useful with nobody on it because the ranking comes from the curated calendar. Community numbers fade in per place-week: listings show "N going" and place pages show counts only from 10 people (SHOW_FROM in src/domain/social.ts); below that the page says "Be one of the first to say you're going". Stay-map cells already need 3 pins. About > Preview > Sample crowd fills every place with a made-up crowd sized by how busy the week is (counts, pins, typical nights), with a "Numbers are made up" banner on Explore. Remove or hide the switch before the public launch.

## How it works

- **Dates**: any range in Feb 1 to Aug 31, 2027. Weeks (for saved answers) run Saturday to Friday (`src/domain/weeks.ts`).
- **Ranking** (`src/domain/rank.ts`): an event or holiday that touches your dates counts in full; a season counts by its share of your dates (up to a week); usual patterns count 0.9 of a confirmed date; the strongest reason sets the score and each extra adds a quarter. Tiers: Packed >= 4.5, Busy >= 2.7, else Some buzz. Filters: Everything, Spring break, Festivals, Nightlife, Big games.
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

1. ~~Create the app record~~ Done 2026-12-16: app ID registered and the App Store Connect record "Where's the Party" created (SKU `wherestheparty`). The first playtest upload was requested the same day.
2. **Later, for shared counts:** create a Firebase project on the Blaze plan (a card on file; expected cost $0 at test scale) and add an iOS app with the bundle id above. Claude will give exact steps when it's time.
