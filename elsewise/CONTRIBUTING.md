# Contributing

Thanks for helping. A few ground rules keep Elsewise safe and low-maintenance:

1. **No site-specific code in the noise engine.** Personas use generic actions only (search, read, scroll, follow a link). Site knowledge goes in `extension/data/` as data.
2. **Every behaviour number needs a source** or must be labelled a tuning default, in `extension/engine/behavior.js` and `docs/behavior-model.md`.
3. **Guardrails only get stricter.** No ad clicking, form filling, CAPTCHA handling or account actions, ever.
4. **No telemetry and no new runtime dependencies** in the extension.
5. Run `npm test` and `python3 -m pytest app/tests` before opening a pull request; run the end-to-end test if you touch the runner.

Persona packs (new topics and storylines) are very welcome: edit `topics.json` or `arcs.json` and run the tests.

By contributing you agree your work is licensed under GPL-3.0-or-later.
