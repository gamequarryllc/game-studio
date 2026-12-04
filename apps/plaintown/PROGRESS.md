# Plaintown: progress

Kept current after every finished item, so a run that is cut off can resume.

## Done (2026-12-04)

- Expo app in `apps/plaintown/`, bundle id `com.gamequarry.plaintown`, the studio plumbing (store, web twins, deep links).
- Event engine: calendar (.ics) reader with repeats, time zones, moved and cancelled times; Ticketmaster, WordPress (The Events Calendar) and city-file readers; kind-of-event classifier; time windows (tonight, tomorrow, weekend, 7 days, a day); duplicate merging; pin grouping.
- Screens: map with time and kind chips, day strip, pins and groups, bottom listing, event card with Navigate; event page; Saved; Settings (sources, calendar links, Ticketmaster key, map app, developer); Find a city; welcome.
- Navigate: Apple Maps, Google Maps (app or web), Waze; ask each time or a set default.
- Web preview map: Leaflet over OpenStreetMap tiles.
- 93 unit tests; browser run of 18 steps at iPhone 17 (light) and iPhone SE (dark), all passing, no console errors.

## In progress

- Nightly city-feed job (`feeds/`, `.github/workflows/plaintown-feeds.yml`).
- First critic review of the screenshots.

## Next

- Owner: App Store Connect app record, then the first TestFlight build (NOTES.md, "Owner actions").
- Owner: a free Ticketmaster key to try on the phone.
- Real-phone pass: Apple Maps pins, clustering, location permission, Navigate into each map app.
- Feature pass (use cases, competitor review), second critic round.
