# Language-model query writer (round 8 prototype)

Round 8 asked whether persona searches written by a language model hide better
than the template generator. The test kept everything else fixed: the same
simulated install (90 days, the product's volume model, the volunteer's
hours, age range and topic proxy), the same sessions, personas, interests and
names read on pages. Only the search text changed.

`skeleton.py` turns simulator output into one line per session (persona,
interest, names read before, number of searches). A writer model gets the
prompt below plus the skeleton and returns the searches, which are put back
into the simulator output and judged with `llm_judge.py` as usual.

Results (one install, one judge run each, judge = Claude, scores only):

| Generator | AI judge J (gate <= 0.20) |
|---|---|
| Templates (round 7 default) | 0.95 |
| Templates, names-first rules | 0.90 |
| Language model (Claude) writing from the skeleton | -0.06 (flagged 5 real searches, 0 persona searches) |

Caveats: a single run; writer and judge are the same model family (a judge
from another family must confirm it); the writer was a large model, not the
small on-device model the product would use. Next: the same test with a
1-3B local model (llama.cpp or Ollama behind the tray app), and held-out judges.

## Writer prompt

The writer sees only aggregate style numbers measured on the device, never
the user's searches.

> For each session, write exactly n searches that this persona would type in
> one sitting, in order. Make them indistinguishable from a real person's own
> searches in this account. The account owner's own style (aggregate, measured
> on their device): mean words {meanWords}; one-word share {oneWord};
> lowercase share {lower}; question share {question}; many searches are
> navigational (the name of a site, app, service, product, model, person or
> place) or very specific lookups; refinements add specifics rather than
> generic words; rare typos, usually retyped right after. Avoid catalogue or
> listicle phrasing ("best X for beginners", "X tips", "X ideas", generic
> "X vs Y", "X reddit" tacked on). Prefer concrete real-world things. Sessions
> on the same interest weeks apart should develop, not repeat. Use the names
> read before when they fit. Keep it believable for the persona's age and life
> stage. No sensitive topics (health, sexuality, religion, politics, money
> trouble).
