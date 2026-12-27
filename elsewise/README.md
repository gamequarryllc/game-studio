# Elsewise

**Elsewise makes the profile that ad networks and data brokers keep about you less useful.** It mixes believable browsing from a few made-up personas into your real browser identity, so a profiler can no longer tell which interests, habits and life events are really yours. You keep browsing normally.

It is free and open source (GPL-3.0). Version 0.1, Linux first. Windows and Mac follow once Linux is proven.

> **Status: early.** Everything below is built and tested against a local test web in a real Chrome. It has not yet run on real Google or Meta accounts, so the two profile readers still need a first live check. See [What's next](#whats-next).

## Who it's for

Elsewise is **not an anonymity tool**. It is for everyday people who want data brokers and ad networks to hold a less accurate profile of them, without rebuilding their whole digital life to get there.

| | <img src="extension/ui/img/plain.svg" width="80" alt="An everyday guy with a price tag"><br>Do nothing | <img src="extension/ui/img/masked.svg" width="80" alt="The same guy in a hero mask"><br>**Elsewise** | <img src="extension/ui/img/anon.svg" width="80" alt="A hooded figure in a hat"><br>Full anonymity |
|---|---|---|---|
| What it does | Brokers profile you accurately | Blurs the profile they already have with believable decoy interests | Stops you from being profiled or identified at all |
| Effort | None | Install it and keep using your browser as usual | Tor, Qubes or Tails, de-Googled devices, VPNs, separate identities, constant discipline |
| Benefits | Zero effort | Set and forget. Keep your accounts, sites and habits. Free, runs on your own computer | Strongest protection. You can't be profiled or easily identified |
| Trade-offs | Your real interests are profiled accurately and resold | Lowers accuracy, doesn't make you anonymous. Can't touch your phone, purchases or email. Decoys show up in your history and ads | Lots of manual work to set up and keep up. New habits and strict opsec in everything you do. Some sites break or block you. You give up convenience (saved logins, sync, recommendations) |
| Who it fits | People who don't mind | People tired of being sold accurately, who want to stay signed in and live normally | Journalists, activists, people facing a capable adversary |

**If your safety depends on not being identified, don't rely on Elsewise.** Use the tools built for that (Tor Browser, Tails or Qubes, a trusted VPN) and the advice of people who specialize in it. Elsewise lowers the accuracy and resale value of your profile. It doesn't hide who you are, where you are or what you do. See [What Elsewise can't cover](#what-elsewise-cant-cover) for the gaps and what helps with each.

## How it works

```
 background app (tray, starts at login)          your browser
 ┌───────────────────────────────┐   native   ┌──────────────────────────────────────┐
 │ opens the browser if closed   │ ◄────────► │ Elsewise extension                   │
 │ battery / metered / CPU /     │ messaging  │  persona engine  → plans sessions    │
 │ call checks                   │            │  runner          → noise window only │
 │ tray: pause, resume, dashboard│            │  readers         → weekly ad-profile │
 └───────────────────────────────┘            │  local dashboard → your score        │
                                              └──────────────────────────────────────┘
```

- **Noise inside your real identity.** The extension browses with your real cookies, logins and fingerprint, in its own separate window. Trackers can't split it from you by device, because it is your device.
- **Personas with storylines.** 2 personas run at once by default (1 to 6 in Settings; 2 hid real interests best in testing). Each has an age, a city, a daily rhythm, 5 to 12 drifting interests and a life event that plays out over weeks: broad research, then narrow, then a decision (for example "moving to Denver" or "buying a Subaru Outback"). Personas retire after 2 to 9 months and new ones replace them.
- **Behaviour from research, not guesses.** Session length, query length, how searches are refined, dwell time and scrolling follow published studies. Every number is logged in the [research register](docs/research-register.md) with its source, how strong the evidence is and where it's used; [docs/behavior-model.md](docs/behavior-model.md) explains the model.
- **Real input.** In Chrome-based browsers the personas type their searches key by key, scroll with the mouse wheel and click links, using real browser input sent only to their own tab (it never moves your pointer or types into your windows). Chrome shows a "debugging this browser" bar while it runs. One switch in Settings turns it off. See [docs/trusted-input.md](docs/trusted-input.md).
- **Searches written on your computer (in testing).** A small open AI model, downloaded once and run locally by the background app, writes the personas' searches. In our tests an AI judge picked out template searches almost every time but couldn't tell the written ones from a real person's. Your own searches never go to it. Why this and the other choices: [docs/why.md](docs/why.md).
- **Watch mode.** The noise window stays open behind your other windows by default, so you can see it working. One switch minimizes it, with a warning: sites can tell a page is hidden, so a hidden window makes the fake browsing slightly easier to tell apart from yours. While hidden, personas still search and open pages on their own schedule, but don't type, scroll or click.
- **Measured automatically.** Before any noise, it reads your Google and Meta ad profiles once (the day-0 snapshot). It reads them again weekly and shows how much of your profile is still really you. You never collect data by hand. See [docs/measurement.md](docs/measurement.md).

## What it never does

- Never buys, posts, comments, messages, likes, follows, signs up, fills in forms or changes account settings.
- **Never clicks ads.** Ad clicks are off and cannot be turned on in this version.
- Never opens, reads or changes your own tabs. It works only in its own window.
- **Never tries to solve or get around a CAPTCHA or bot check.** When it meets one it stops, logs it and rests that search engine for a day.
- Never follows sign-out, account, settings, checkout or download links.
- Never searches adult, illegal, violent, drug, gambling or sensitive personal topics (health, pregnancy, sexuality, religion, politics, debt). You can add your own words.
- Sends nothing anywhere. No telemetry, no account, no server. See [PRIVACY.md](PRIVACY.md).

Full list: [docs/guardrails.md](docs/guardrails.md).

## What Elsewise can't cover

Elsewise adds noise only in the desktop browser it runs in. Everything else you are signed in to keeps sending clean data, and the biggest risk is that this clean data becomes a reference for spotting the noise.

| Not covered | Why it matters | What helps outside Elsewise |
|---|---|---|
| Your phone, or any other device on the same account or home network | It gives platforms a clean reference profile, so laptop-only interests can be flagged as noise or as another person | Personas partly overlap real interests to blunt this. Resetting the phone's ad ID helps. An Android companion may come later; iOS can't run background browsing |
| Purchases and payment cards | Real purchase data is the strongest signal brokers have, and noise never buys anything | A virtual or privacy card service |
| Gmail and other email | Receipts, bookings and newsletters reveal real interests | A separate email provider |
| YouTube watch history and Google Maps location | Rich, signed-in data, mostly from the phone or TV | Pausing watch and location history |
| Phone apps (social, shopping, games) | App SDKs report to Meta, Google and brokers with a device ad ID | Resetting or deleting the ad ID |
| Smart TVs and other household devices | TVs report what you watch and share your home IP | Turning off viewing data in the TV's settings |
| Offline broker data (public records, loyalty cards, warranty cards, voter files) | Name, address, age, income and household come from offline sources | Nothing from noise. Elsewise doesn't send deletion requests |
| Someone holding your unlocked computer (theft, seizure, malware, backups) | Elsewise keeps its personas and the searches each one made (to avoid repeats for a year), so whoever has a copy of your browser can tell much of the noise from you. Its activity log and page pictures keep details for one week only | Full-disk encryption and a screen lock. Keep backups encrypted too |

Elsewise doesn't hide your IP address or location either. A VPN is a separate tool.

## Install (Linux)

```sh
git clone https://github.com/gamequarryllc/game-studio.git
cd game-studio/elsewise
./install.sh
```

Then add the extension: open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick `~/.local/share/elsewise/extension`. Details, Firefox and troubleshooting: [docs/install-linux.md](docs/install-linux.md).

The extension works on its own. The background app adds two things: it opens your browser when it is closed (so sessions can run), and it pauses the noise when the battery is low (unplugged at 20% or less), on metered connections, high CPU, full-screen apps and calls.

## Repository layout

| Path | What it is |
|---|---|
| `extension/` | The browser extension (Chrome-family and Firefox, Manifest V3, no build step) |
| `extension/engine/` | Persona engine and behaviour model (pure JavaScript, unit tested) |
| `extension/data/` | Personas, storylines, query phrasing, guardrails and readers as plain JSON. Update these, not the code |
| `extension/runtime/` | The runner in the background worker |
| `extension/ui/` | Dashboard, popup and the noise window's idle page |
| `app/` | The background app (Python 3.9+, standard library; tray icon optional) |
| `tests/` | Engine tests and the end-to-end test in a real Chrome |
| `analysis/` | Script for the 60-day controlled test |
| `docs/` | Architecture, behaviour model, measurement, guardrails, test plan, maintenance |

## Run the tests

```sh
npm test                                   # engine and metrics (Node 20+)
python3 -m pytest app/tests                # background app
npm i --no-save puppeteer-core && CHROME_PATH=/path/to/chromium node tests/e2e/run.mjs   # end to end (Chromium or Chrome for Testing)
```

## What's next

1. First live check of the Google and Meta readers on a real account.
2. The pre-registered 60-day controlled test on two fresh test accounts ([docs/preregistration.md](docs/preregistration.md)).
3. Publishing to the Chrome Web Store and Firefox Add-ons (signing).
4. Windows and Mac installers.

## Support

Elsewise is free. A donation link will go here.

## Disclaimer

Elsewise is provided "as is", without warranty of any kind, as set out in sections 15 and 16 of the [GNU General Public License v3](LICENSE). You use it at your own risk and are responsible for following the terms of the websites it visits and the laws where you live.

Elsewise is an independent project. It is not affiliated with, endorsed by or sponsored by Google, Meta, Microsoft, Amazon, DuckDuckGo or any other company named in this repository. Their names are used only to describe what Elsewise measures or works with.

Elsewise reduces how useful the inferred profile about you is. It does not hide your IP address or location, cannot change facts that are tied to your accounts (name, email, purchases), and cannot remove data collected in the past.
