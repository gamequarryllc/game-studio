# Real input mode

**Status:** on by default in Chrome-based browsers (owner's decision,
2026-12-05, after reading the legal review). Turn it off in **Settings → Real
input**. The `debugger` permission is requested at install, so Chrome lists
"Access the page debugger backend" among the extension's permissions.
Firefox has no `chrome.debugger` and always uses the normal method.

## What it changes

By default the page script in the noise tab scrolls with `window.scrollTo`,
the background opens links by navigating, and searches go straight to the
results address. All of that is visible to any page: script-made events
carry `isTrusted = false`, a search that arrives without anyone typing
leaves no keystrokes, and nothing ever clicks.

With **Settings → Real input** on (the default):

- **Searches** open the engine's home page. The pointer moves to the search
  box, clicks it and types the query key by key, with occasional slips that
  get corrected with Backspace. Then it presses Enter.
- **Scrolling** uses mouse-wheel notches.
- **Links** are brought into view with the wheel, checked (nothing else
  sits on top of the link, and it is the exact URL that already passed the
  guardrails), and then clicked with a pointer movement.

If any step fails (the box isn't found, the page changed, or you cancelled
the debugging bar), that step falls back to the default method.

## How: chrome.debugger, not OS-level input

| | chrome.debugger `Input.*` (chosen) | OS-level input (xdotool / ydotool / uinput) |
|---|---|---|
| Your mouse and keyboard | Untouched. Events go to the noise tab's page only | Drives the single shared pointer and keyboard |
| While you use the computer | Works; the window stays behind yours, unfocused | Can't: keys go to whichever window has focus, so it must grab focus and stop the moment you touch anything |
| X11 / Wayland | Same everywhere | Wayland allows only uinput (root or a udev rule) |
| Firefox | Not available (falls back) | Would work |
| Visible sign | Chrome shows "Elsewise started debugging this browser" while attached | None |

Alex decided personas keep their own pace while he uses the laptop. OS-level
input can't do that safely, so this mode uses chrome.debugger. To limit what
it can do:

- It attaches only to the noise tab. Every command first checks
  `isNoiseTab`, and it detaches when the session ends.
- It uses only the `Input` and `Emulation` domains. The page sees itself as
  focused (`Emulation.setFocusEmulationEnabled`), the way a page you click
  in would. It never enables `Runtime`.
- `debugger` is an optional permission, requested only when you turn the
  switch on, so default installs don't carry it.
- Cancelling Chrome's bar detaches it and turns the mode off until the
  browser restarts.

## Behaviour models (engine/humanInput.js)

All of these are also logged in the [research register](research-register.md).

| What | Model | Source |
|---|---|---|
| Pointer movement time | Fitts' law, MT = a + b·log2(D/W + 1), a = 230 ms, b = 166 ms/bit, ±15% | MacKenzie (1992), "Fitts' law as a research and design tool in HCI", *Human–Computer Interaction* 7(1) |
| Pointer trajectory | Minimum-jerk speed profile on a gently curved path, ~60 Hz samples, sub-pixel tremor | Flash & Hogan (1985), "The coordination of arm movements", *J. Neuroscience* 5(7) |
| Landing | Primary movement 7% off target, then a corrective sub-movement (70% of moves) | Meyer et al. (1988), "Optimality in human motor performance", *Psychological Review* 95(3) |
| Typing speed per persona | Each persona gets a words-per-minute speed drawn from the population: mean 51.56, SD 20.20, kept within 20–120 | Dhakal, Feit, Kristensson & Oulasvirta (2018), "Observations on typing from 136 million keystrokes", CHI '18 ([pdf](https://www.pokristensson.com/pubs/DhakalEtAlCHI2018.pdf)) |
| Typing rhythm | Keydown-to-keydown intervals are log-normal (σ 0.45) with the mean set by the persona's WPM (12000 / WPM ms, ≈ 233 ms at 52 WPM; the paper reports 238.66 ms), floor 60 ms, slower at spaces | Same |
| Pace from query to query | Each typed query is a little faster or slower than the persona's usual (log-normal, σ 0.15) | Tuning default: the paper reports differences between people only |
| Rollover | Fast typists press the next key before letting go of the last one. Rollover share is interpolated from 7.6% (slowest 10%, < 26 WPM) to 49.9% (fastest 10%, > 78 WPM) | Dhakal et al. (2018) |
| Key hold | Log-normal, median 95 ms | Killourhy & Maxion (2009), "Comparing anomaly-detection algorithms for keystroke dynamics", DSN '09 (benchmark data) |
| Slips (fixed) | Wrong neighbouring key, noticed after 250–700 ms, fixed with Backspace. Rate per letter is interpolated from 9.05% (slowest) to 3.40% (fastest) corrections per keypress, so slower typists slip more | Dhakal et al. (2018); across typists, error corrections correlate with WPM at r = −0.36 |
| Rushing | A faster-than-usual query slips more: slip rate × pace² | Speed–accuracy trade-off (Wickelgren 1977, *Acta Psychologica* 41); the exponent is a modelling assumption |
| Typos left in | See behavior-model.md: about 10–15% of searches go out with a typo, in both input modes | Cucerzan & Brill (2004) |
| Wheel | 100 px notches in flicks of 2–5, 35–110 ms apart, with rests between flicks | Typical mouse-wheel behaviour; to be checked against M4 |

## Guardrails (unchanged)

- Volume caps are unchanged (15 searches per persona and 60 in total per day).
- Ad clicks stay off. A link is clicked only if it already passed the
  ad-link and never-follow checks. Before the click, the page checks that
  the element under the pointer is that link and not an ad or an overlay.
- Every address the noise tab reaches is checked, not only the ones we
  navigate to. Landing on an ad-click or blocked address stops the session
  and counts as a safety incident (M8).
- Any bot check or CAPTCHA still stops the session on the spot. Nothing in
  this mode tries to solve or avoid one.
- It is not tuned against third-party bot detectors, and we don't claim it
  is undetectable. Detectability is measured only on pages we host (M4).

## Test

`tests/e2e/run.mjs`, step 11, runs a session in this mode against the local
fake web. Every page there logs whether keyboard, wheel and click events
were trusted. The test requires keystrokes and a click, and requires every
logged event to be trusted.
