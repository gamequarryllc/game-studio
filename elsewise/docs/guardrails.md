# Guardrails

Elsewise only reads and browses. Every rule below is enforced in code and, where it is a list, kept as data in [`extension/data/guardrails.json`](../extension/data/guardrails.json).

| Rule | How it is enforced |
|---|---|
| Never touches your tabs | Scripts are injected only into the noise tab, never declared for all sites. Every navigation checks the target is the noise tab; anything else is refused and counted (M8). The end-to-end test checks a user tab stays untouched |
| Never clicks ads | Ad click-through addresses and ad containers are filtered out in the page, and every chosen link is checked again in the background before it opens. Refusals are counted. Ad clicks cannot be turned on in v1 |
| Never solves or evades bot checks | If an address or page text looks like a CAPTCHA or bot challenge, the session stops at once, the event is logged and that search engine rests for 24 hours. There is no code that interacts with a challenge. Bot-detection score tests (reCAPTCHA, Cloudflare) are only ever run on test pages we host ourselves |
| Never commits you to anything | The only typing is a search query into a search engine's own search box (real-input mode), and the only clicks are on that box and on links that already passed these checks. It never submits other forms or clicks buttons. Links to sign-out, sign-in, account, settings, checkout, cart, sign-up, share, delete, payment and downloads are never opened |
| Topic blocklist | Since 2026-12-06 personas may search anything believable (health, religion, politics, dating, money, legal topics, gambling and hunting included). Still blocked in generated queries and in links: adult content, illegal downloads and goods, weapons, explosives and extremism, hard drugs, self-harm, and any street address. You can add words in Settings |
| Polite volume | At most 15 searches per persona and 60 in total per day; by default it starts at your own search rate and grows slowly; low pacing; quiet hours |
| Doesn't get in your way | Opens its window behind yours without taking focus, and keeps its own pace whether or not you are using the computer, so persona timing never depends on you. The noise tab is muted. Pop-ups from noise pages are closed |
| Rests when it should | With the background app: pauses on a low battery (unplugged at 20% or less), metered connections, sustained CPU load (5-minute average above 85%, not in the first 10 minutes after startup), full-screen apps (X11) and when the microphone is in use |
| Real input stays in its tab | Real-input mode (on by default in Chrome-based browsers, off with one switch) sends input only to the noise tab through `chrome.debugger`, using only the Input and Emulation domains. It is not tuned against third-party bot detectors and is never described as undetectable. Same caps and the same hard stop at any challenge. See [trusted-input.md](trusted-input.md) |
| History | Noise stays in your history by default. Optional cleaning removes noise visits after each session, except pages you had visited yourself. With Chrome Sync on, Chrome applies deletions to the synced copy too, which would label the noise, so cleaning is off by default |
| Nothing that syncs to your account | Personas never create bookmarks, saved passwords, autofill entries or reading-list items: Elsewise has no bookmarks permission, and the only key combination real input sends is Ctrl+A inside the search box (never Ctrl+D, Ctrl+C or Ctrl+V), so it never touches bookmarks or the clipboard. Bookmarks sync to your Google account, as history deletions do |
| No deletion or opt-out requests | They would confirm which data is real |
| Transparent | Every action of the last week is in the local activity log (older days keep totals and safety notes). One click turns it off |
| No telemetry | Nothing is sent anywhere |
