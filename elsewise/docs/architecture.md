# Architecture

Two parts: a browser extension that does all the browsing, and an optional background app that keeps it running.

## Extension (`extension/`)

Manifest V3, plain JavaScript modules, no build step, one manifest for Chrome-family browsers and Firefox (`background.service_worker` for Chrome, `background.scripts` for Firefox).

- **Persona engine** (`engine/`): pure functions. `personas.js` creates and evolves personas (storyline stages, weekly interest drift, monthly add or drop, retirement). `planner.js` turns a persona into a day plan (session start times) and a session plan (queries). `behavior.js` holds the research-based parameters. Nothing here touches the browser, so it is unit tested in Node.
- **Data** (`data/`): everything that may need updating lives here as JSON. Topics and their query phrasing, life-event storylines, slot words, population figures, search-engine address templates, guardrail lists, the category map and the two profile readers.
- **Runner** (`runtime/engine.js`): runs in the background worker. A one-minute alarm checks what is due. Every step is saved to storage, because the browser can stop and restart the worker at any time.
- **Noise window** (`runtime/noiseWindow.js`): one window with one tab. Every navigation checks it targets that tab; anything else is refused and counted (M8). Pop-ups opened by noise pages are closed. The tab is muted.
- **Page script** (`content/page.js`): injected only into the noise tab, never declared for all sites. It waits and scrolls for the planned dwell time, then reports which ordinary link it would open next. It filters out ads, sign-out/account/checkout links and blocked words. It never types or submits.
- **Dashboard** (`ui/`): status, personas, activity log, measurement and settings. Page text is only ever inserted with `textContent`.

### A session, step by step

1. The alarm finds a due session. If you are using the computer, it starts fewer sessions and never opens a new window in front of you.
2. The planner picks the storyline or an interest and 1 to 6 queries.
3. The runner opens the search address in the noise tab.
4. When the page loads, the runner injects the page script with a task: dwell time, scroll plan, whether to pick a link, keywords and guard lists.
5. The script reads, then sends back the link it picked (or none), the ads it saw and the data used. The runner checks the link against the guardrails again and tells the script to open it.
6. After the last page, noise visits are removed from local history and the tab returns to the idle page.

Bot check at any step: the session stops, the event is logged and that search engine rests for 24 hours.

## Background app (`app/`)

Python 3.9+, standard library only (tray icon via optional `pystray` and `Pillow`).

- **Native host** (`native_host.py`): the browser starts it when the extension connects. It sends the extension the computer's conditions every 30 seconds and passes on tray commands. It writes the extension's status to `status.json`.
- **Tray app** (`daemon.py`, `tray.py`): starts at login. If the extension has gone quiet and no browser is running, it opens your browser inside active hours (not on a low battery or metered connection). Chromium browsers open straight onto the extension's idle page, which the extension adopts as its noise window. If the extension doesn't answer within 4 minutes, it backs off, and it gives up for the day after 3 tries, so a missing extension can never cause a launch loop.
- **Conditions** (`conditions.py`): low battery (unplugged at 20% or less; sysfs, Windows power status, pmset), metered network (NetworkManager), CPU (`/proc/stat`), microphone in use (ALSA capture state, a sign of a call) and full-screen windows (X11). Each check returns "no" when it can't tell.
- **Install** (`install.py`, `autostart.py`): registers the host for each browser and adds the login item (Linux autostart entry, a Windows Run key or a Mac LaunchAgent).

The tray app and the native host talk through files in the data folder (`status.json` and a `commands/` folder), written atomically. A Flatpak browser runs the host inside its sandbox, where it can only see the browser's own folder, so that host keeps these files in `~/.var/app/<id>/data/elsewise/state/`. The tray app reads status from every such folder, writes commands to all of them, and also writes `conditions.json` there, because a sandboxed host can't see the battery, network or other apps itself.

## Design rules

- Runs for years with little upkeep: no site-specific code in the noise engine, content in data files, readers that fail visibly instead of reporting false numbers.
- No dependence on APIs being retired (Chrome's Topics API is not used).
- No third-party runtime dependencies in the extension.
