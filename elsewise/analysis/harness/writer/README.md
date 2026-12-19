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

## Judging the on-device writer (round 9 on)

1. On the test machine: `python3 -m elsewise_app writer bench --model qwen3.5-4b --skeleton skeleton.jsonl --style style.json --out w.jsonl`
2. Put the answers back into the simulated sessions: `python3 skeleton.py fill sim.jsonl w.jsonl filled.jsonl`
3. Type them the way the extension does (kept typos at the persona's and the user's rate, most retyped right after): `node type.mjs filled.jsonl style.json typed.jsonl`
4. Build and score the judges on `typed.jsonl` (`llm_judge.py build ... --personas typed.jsonl`, with `--framing added`, `profile` and `analyst`). The analyst judge is the headline since round 17: it plays a data buyer naming the person's true interests, and passes when the real interests don't stand out (at most 2 of its top 5 real, rank AUC <= 0.65). Run it with the full history and with `--history-days` equal to the days Elsewise ran.

Step 3 matters from round 10 on: the planner types written sessions with the same kept typos as template ones, so judging untyped output would test searches no installed copy types.

Repeat runs and controls (round 16): judges are close to all-or-nothing, so judge every condition at least four times (a fresh judge on the same prompt file; `llm_judge.py --seed` only changes anything with `--ratio`). `type.mjs --seed S` redraws only the typing; `type.mjs --no-typos` with `llm_judge.py build --strip-typos` is the control with no retyped typos on either side, so the judge sees only topics, wording and timing.

## Judge set v2 (after the search gate passes)

v1.1 stays the gate judge until the search gate passes. v2 re-judges the same build folders:

1. `python3 judge_v2.py build --from <v1 strict folder> --out <v2 folder> --prompt strict` (and `--prompt analyst` from an analyst folder; a 730-day strict folder gives the analyst the long view).
2. Same family: a fresh Claude session reads only `prompt.txt` and writes `answer.txt`. Second family, on the bench PC: `python3 judge_v2.py ask --out <v2 folder> --backend ollama --model gemma4:12b --num-ctx 131072 --seed N` (or `--backend openai --endpoint http://127.0.0.1:8080/v1` for llama-server started with `-c 131072 -fa on --cache-type-k q8_0 --cache-type-v q8_0`). Endpoints must be on this computer or a private network; `ask` stops if the prompt doesn't fit the context.
3. `python3 judge_v2.py score --out <v2 folder>`: v1's scorers on the answer's final JSON; an answer with no JSON is recorded as NO ANSWER, never guessed.
