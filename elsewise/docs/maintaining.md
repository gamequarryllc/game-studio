# Maintaining Elsewise

Elsewise is built to need little upkeep. Almost everything that can go stale is a JSON file in `extension/data/`.

## Routine updates

| What | File | When |
|---|---|---|
| Interests and query phrasing | `topics.json` | Any time; keep queries short (2 to 4 words) |
| Life-event storylines | `arcs.json` | Any time; each needs broad, narrow and decision stages |
| Car models, destinations, job titles... | `slots.json` | Once a year or so |
| Population mix, cities, names | `population.json` | When census figures change, or to localise |
| Search engines | `engines.json` | If an address format changes |
| Blocked words, never-follow links, ad and bot-check patterns | `guardrails.json` | When something slips through |
| Ad-profile readers | `readers.json` | When Google or Meta change those pages (see below) |

Run `npm test` after editing: it checks every query against the blocklist and that no `{slot}` is left unfilled.

## When a reader breaks

The dashboard shows the reader as "Unavailable" with the reason (unexpected page, page changed, too few topics). To fix it, open the page yourself and compare with `readers.json`:

- `url` and `expectHosts`: where the page lives now.
- `pageMarkers`: words that only appear on the right page.
- `boilerplate`: interface words to drop from the topic list.
- `itemFollowedBy` (optional): the button labels that sit under every topic (Google: "Fewer like this"). When set, only the line right before them is taken, which ignores menus and headings. If the labels change and fewer than `minTopics` match, the reader falls back to `boilerplate` filtering.

**First live check (to do once):** sign in on a test account, click **Measure now**, then look at Measurement → Latest topics. Anything there that is an interface label rather than a topic belongs in `boilerplate`.

## Publishing

- **Chrome Web Store:** remove the `key` field from `manifest.json` in the uploaded copy (the store assigns its own id). Then add the store id to the native host's allowed list: `python3 -m elsewise_app install --chrome-id <store id>`, or add it to `CHROME_EXTENSION_IDS` in `app/elsewise_app/__init__.py`.
- **Firefox Add-ons:** sign with `npx web-ext sign --source-dir extension --channel unlisted` (needs an AMO API key) or list it publicly. The add-on id is fixed in the manifest. `npx web-ext lint --source-dir extension` should show 0 errors; its 2 warnings (`background` permission and `service_worker`) are expected and are there for Chrome.

## Tests

- `npm test`: engine and metrics.
- `python3 -m pytest app/tests`: background app.
- `node tests/e2e/run.mjs`: a real Chrome against a fake local web, with the real background app. It checks the day-0 snapshot comes first, guardrail links are never opened, ads are sampled but not clicked, the user's tab is untouched, history is cleaned, bot checks stop a session, the dashboard renders, and the app link works.
