# Where's the Party

Pick a week, see where everyone your age is going, and drop a pin where you'd stay. A proof of concept; see NOTES.md.

## Run it

```bash
npm install
npm run check          # lint, typecheck, tests, web and iPhone bundle exports
npx expo start --web   # the web preview
```

Browser run: `APP_BASE_URL=/game-studio/apps/wheres-the-party npx expo export --platform web && node e2e/run.cjs`.

## Install it as an app

The iPhone build runs on GitHub Actions ("iOS app build", `tools/ios_app_build.sh`).
A TestFlight upload needs the app record in App Store Connect first (NOTES.md,
"Owner actions"). After that, a push that changes `testflight-request.json`
asks for a build.

Preview: https://gamequarryllc.github.io/game-studio/apps/wheres-the-party/
