# Plaintown: notes

What's on around you, on a map. The owner asked for it on 2026-12-04: land in a new city, look at the map, and see fun things going on (swing dancing, bar crawls, community volunteering, meetups) as pins with their times; filter by tonight, the end of the weekend or a chosen day; tap one and send it to the GPS. "Plaintown" is a working name; the owner said the name does not matter yet.

Owner decisions (2026-12-04): an iPhone app in this studio, headed to TestFlight; opens on where you are; ignore free vs Pro for now ("we're just building it"); pay for nothing and run no servers if at all possible. It is a proof of concept first.

## Art direction: the late edition

The listings page of a city weekly, not a dashboard.

- **Newsprint and ink by day** (`#F4F2EC`, ink `#141519`), **a street after dark by night** (`#0F1114`). One **marquee amber** (`#F5B700` / `#FFC52E`) for what's on now and the chosen time filter. The main button is ink by day and amber by night.
- **Lettering.** Big Shoulders Display (condensed sign-painter capitals, SIL Open Font License; only the 700 and 800 weights are bundled) for headings, times and section heads; the system font for everything you read or tap.
- **Listings columns.** Sections open with a heavy rule and a condensed head, like a column in a paper; times sit in a left column in the display face; no rounded grouped cards in Settings.
- **Kinds of event are inks**: each has a colour and an SF Symbol, used on its pin, its chip and its tag.
- **The map leads.** Time chips, then kind chips with counts, float over the map; a single bottom listing says "11 things on tonight" and opens to the list; a tapped pin becomes a card with a big Navigate button.
- Copy is short and plain: "Nothing found tonight", "Zoom in on a city", "Navigate".

It must not share a visible template with the other studio apps (guideline 4.3): the plumbing is Plainpins', the look is its own.

## How it works

- **Map.** Apple Maps through `expo-maps` on the iPhone (muted streets so the pins carry the colour); Leaflet over OpenStreetMap tiles on the web preview. Pins that would overlap are grouped into one with a count; tapping a group of separate places zooms in, tapping a group at one venue lists its events.
- **Looking an area up.** When the map settles somewhere new (moved more than about half its width, or zoomed out a lot), every source is asked for the coming eight days around the middle of the map. Filtering by time and kind happens on the phone without asking again. Wider than a metro area (about 1.6 degrees across), the app asks you to zoom in instead of loading a whole region.
- **Time windows** (phone's own time): Tonight = now until 4 AM (from 2 AM on, "tonight" means the coming evening); Tomorrow = 5 AM to 4 AM; This weekend = Friday 5 PM to Monday 4 AM (from now if it is already the weekend); Next 7 days; Pick a day = 5 AM to 4 AM on that day. An event that has started and not ended counts; one with no end time is taken as two hours.
- **Navigate** opens Apple Maps, Google Maps (the app if installed, else the web) or Waze, asking each time unless a default is set in Settings.
- **Storage.** One JSON document on the phone: settings, calendar links, saved events (kept whole, dropped the day after they end) and the addresses already looked up.

## Where events come from (research 2026-12-04)

The hard part of this app is data, at $0 and with no server.

| Source | What it covers | Cost and access | Used? |
| --- | --- | --- | --- |
| Ticketmaster Discovery API | concerts, comedy, sports, theatre, some festivals; almost every US city | free key, 5,000 calls a day | yes: each person pastes their own key (Settings) |
| Public calendars (.ics, Google Calendar, Meetup group calendars) | dance clubs, volunteer groups, libraries, parks, breweries, run clubs | free, published to be subscribed to | yes: the nightly city job and "Your calendars" |
| WordPress sites with The Events Calendar | many venues, nonprofits, neighbourhood groups | free public JSON API | yes: same two places |
| Eventbrite | lots of community events | public search API shut down in 2020; only an organiser's own events | no |
| Meetup API | meetups of every kind | needs a paid Meetup Pro plan | no (group .ics calendars are used instead) |
| PredictHQ, SeatGeek, AllEvents | broad | paid, or approval needed | no |
| VolunteerMatch / Idealist | volunteering | partner-only API | no |
| Scraping event sites | anything | breaks their terms and breaks often | no |

- **The nightly city job** (`feeds/build.ts`, `.github/workflows/plaintown-feeds.yml`) runs on GitHub Actions every morning. For each city in `feeds/sources.json` it reads the listed calendars with the app's own parsing code, looks addresses up on OpenStreetMap's Nominatim (one a second, as its policy asks, all answers cached), drops duplicates and pushes `index.json` and `cities/<id>.json` to the `plaintown-feeds` branch. The app fetches those from raw.githubusercontent.com. Free on a public repo; no server; `main` is never touched.
- Adding a city is adding an entry with its calendars to `sources.json`. Tampa is the first. The owner's other test city is kept out of this public file until the owner says it may go in (it is on the private term list).
- First runs (2026-12-04): of 13 trial sources only three answered: Tampa Bay Dancing (Meetup, empty this week), Tampa Bay Swing (Meetup, one event whose address could not be placed) and the Tampa Bay History Center (6 events). The rest were 404s, a 403, a dead site, or a page that was not a calendar, and were removed. Tampa needs more real calendars before it looks lively; the workspace cannot browse those sites to find them.
- Meetup group calendars are Meetup's own "subscribe" export. If the owner would rather not lean on them in the shared job, drop those lines; people can still add them under "Your calendars".

## Privacy

No account, no analytics. To look an area up, the app sends the middle of the map (and the person's own key) to Ticketmaster, fetches the city files from GitHub, and fetches the person's calendar links. Location is only used to centre the map. The App Store privacy label will likely need "Coarse location, not linked to you" for the Ticketmaster request; decide when the listing is drafted.

## Money

Not decided (the owner: don't worry about free vs Pro yet). Nothing is sold; `npm run check:release` refuses a store build until this is settled. Ideas for later: free for everything with your own sources; Pro for more saved events, home-screen widget for "tonight near me", extra cities in the nightly job.

## Use cases and feature ideas

Who would use it: someone just landed in a city for work or a trip; a new resident finding their crowd; a dancer looking for a social tonight; a volunteer looking for a shift this weekend; a couple deciding what to do tonight.

| Idea | For whom | Value | Effort | Decision | Free or Pro |
| --- | --- | --- | --- | --- | --- |
| Add to Calendar from an event | everyone | high | small | next | free |
| "Free only" filter | budget | medium | small | next (logic exists) | free |
| Search events by words ("swing", "trivia") | dancers, regulars | high | small | next | free |
| Home-screen widget: tonight near me | regulars | medium | medium | later | Pro? |
| More cities in the nightly job | travellers | high | ongoing | as sources are found | free |
| Suggest a calendar for a city (sends a link to the studio) | locals | medium | medium | later; needs somewhere to receive it without a server (a GitHub issue link) | free |
| Notifications for saved events | everyone | medium | small | later | free |

## QA

- Design critic, round 1: "almost". Fixed: the headline said "on on"; the map now names the area under the headline (Apple's geocoder on iPhone, nearest big city on the web); group counts were unreadable in dark mode; the map credit hid under the tab bar; the key field fell back to a serif on web; the event card lost its redundant info button and source line; the empty listing has one line and a "Show this week" button; settings copy trimmed. Kept: one colour per kind of event (rainbow pins) as the art direction asks.

- 93 unit tests: calendar parsing (repeats, time zones and clock changes, moved and cancelled times, all-day, damaged files), time windows and wording, kind classifier, Ticketmaster / WordPress / city-file readers, pasted-link handling, duplicate merging, pin grouping, the saved document, directions links, map geometry, the sample town, and the source loaders with a pretend network.
- Browser run (`e2e/run.cjs`): 18 steps at iPhone 17 in light and iPhone SE in dark, from a fresh install through the sample town, the city file, an event page, Navigate (Google and Apple), saving, pins and groups, every time filter, a kind filter, a bad and a good calendar link, a refused Ticketmaster key, removing a calendar, Find a city, zooming out too far, reload and Start over. Every outside service is answered by the script. No console errors.
- Bugs found by the run and fixed: modals stepped back through the tab history instead of closing; the web map produced NaN positions after switching tabs and missed moves made while hidden; at 2-4 AM "tonight" had almost nothing left in it; all-day events read as the night before.

Known gaps:
- The real Apple map has only been compiled, not seen. Pins, groups (the count shows as a monogram on iOS 17+), location permission and Navigate into each app need the first TestFlight pass.
- The web preview shows no streets when the workspace runs it (tiles cannot be fetched there); the live preview shows OpenStreetMap streets.
- No live data has been seen yet: Ticketmaster needs a key, the nightly job has not run.

## Owner actions

1. **Create the app record** in App Store Connect (Apps > + > New App): iOS, name "Plaintown" (or anything; it can change), bundle id `com.gamequarry.plaintown` (register it under Certificates, Identifiers & Profiles first if it is not offered), SKU `plaintown`. Then tell Claude, who adds `testflight-request.json` to start the first upload.
2. **Ticketmaster key** (free, optional for the first test): developer.ticketmaster.com > sign up > My Apps > copy the Consumer Key > paste it in the app under Settings > Add a free key.
3. **Decide** whether the owner's other test city may appear in the public `feeds/sources.json`.
