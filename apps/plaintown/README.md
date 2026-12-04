# Plaintown

What's on around you tonight, on a map. Pan over any town to see dance nights,
bar crawls, volunteering, shows and meetups as pins; filter by tonight,
tomorrow, the weekend, the next 7 days or any day, and by kind; tap a pin and
Navigate hands the address to Apple Maps, Google Maps or Waze.

"Plaintown" is a working name. Design, sources and decisions: `NOTES.md`.
Where the build is: `PROGRESS.md`.

- Web preview: https://gamequarryllc.github.io/game-studio/apps/plaintown/
  (open "Look around the sample town" on the first screen)

## Where events come from

1. **Ticketmaster** (Discovery API, free): concerts, comedy, sports, theatre.
   Each person pastes their own free key in Settings; it stays on the phone.
2. **Local calendars**: a nightly GitHub Actions job (`feeds/`) reads public
   calendars per city and writes one file per city to the `plaintown-feeds`
   branch. The app reads those files straight from GitHub.
3. **Your calendars**: any public .ics / webcal link, public Google Calendar,
   or WordPress site running The Events Calendar, added in Settings.
4. **Sample town** (Settings > Developer): made-up events at real spots in
   Tampa, for the preview and for trying the app.

No account, no analytics, no server of the studio's own.

## Run it

```bash
npm install
npm test            # unit tests (calendar parsing, time windows, merging, sources)
npm run lint && npm run typecheck
APP_BASE_URL=/game-studio/apps/plaintown EXPO_OFFLINE=1 npx expo export --platform web
node e2e/run.cjs    # the browser run (needs Playwright)
```

## Install it as an app

The iPhone build runs on GitHub Actions ("iOS app build", `tools/ios_app_build.sh`).
A TestFlight upload needs the app record in App Store Connect first (NOTES.md,
"Owner actions"). After that, a push that changes `testflight-request.json`
asks for a build.
