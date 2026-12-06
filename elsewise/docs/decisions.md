# Decisions and why

The big choices behind Elsewise, in plain language, with the evidence for each. It's written so that anyone (including whoever writes the website or store listing later) can explain *why* Elsewise works the way it does without digging through the harness.

The detailed numbers live in the [research register](research-register.md) and [`analysis/harness/`](../analysis/harness/). This page tells the story and links to them.

**How to add an entry:** whenever we pick one approach over another for a reason worth explaining, add a section here in the same commit. Give the date, the problem, the decision, the evidence (numbers, not adjectives), what it means for the user, and what's still unproven. Keep the "safe to say" line honest: only claims we can back with a number today.

---

## 1. A local AI writes the persona searches (2026-12-05, testing)

**The problem.** Our earlier persona searches came from templates: lists of searches per topic, reworded per install. They looked fine to a person skimming them, but they didn't read like a real person's searches. Each round of red-teaming found another giveaway: no one-word searches, too many capitals, "best X for beginners" listicle wording, the year tacked onto searches, cities the user doesn't live in. We fixed each one and the next judge found another. Template searches are *inorganic*: they follow a pattern, and a pattern can be learned and filtered out.

That matters because the point of Elsewise is that your real interests get lost among believable ones. If an ad system (or anyone reading your history) can tell which searches are fake, it can throw them away and your profile is untouched.

**What we tested.** We kept everything else the same (the same simulated 90 days, the same personas, sessions, timing and pages read) and changed only who wrote the search text. Then we asked an AI judge, which saw the whole history and was told some of it might be fake, to pick out the fake searches. The score is Youden's J: 1.0 means it catches every fake with no false alarms, 0 means it's guessing. Our release gate is 0.20 or below.

| Who wrote the searches | Judge 1 (spot the fakes) | Judge 2, never used for tuning (build an ad profile) | Share of the ad profile that came from personas |
|---|---|---|---|
| Templates (our best version) | J 0.95: almost every fake caught | J 0.93 | 6% |
| A language model, from the same session outline | J -0.06: no better than chance (it flagged 5 real searches and 0 fake ones) | J 0.00 | 62% |

Rounds 8 and 8b: [`analysis/harness/writer/README.md`](../analysis/harness/writer/README.md), register entries `held-out-judges` and `on-device-writer`.

In plain terms: with templates, the fake searches were obvious and barely touched the ad profile (6%). With searches written by a language model, the judge couldn't tell them apart from the owner's, and personas made up 62% of the evidence in the profile it built.

**Why it has to be local, not a cloud AI:**

- **Your searches never leave your computer.** The writer only sees the persona, the topic, names the persona read on earlier pages, the persona's own earlier searches, and five summary numbers about your style (average words per search, share of one-word, lowercase and question searches). It never sees your actual searches, and nothing goes to a server.
- **A cloud service would defeat the purpose.** If a company's API wrote the fake searches, that company would hold an exact list of which searches in your history are fake, tied to your account or IP address. That list is the one thing that must not exist anywhere.
- **No account, no subscription, no per-search cost.** The model is a free, open (Apache-2.0) model that runs on your laptop. It keeps working offline and if we ever go away.
- **Light on your computer.** It runs at the lowest priority on at most half your cores (max 4), only listens on your own machine (127.0.0.1, with a random key), starts for a batch and then stops. The model and runtime are downloaded once from pinned addresses and checked against fixed SHA-256 fingerprints before use.

**How it runs on a normal laptop** (2026-12-05 benchmark, 11th-gen Intel i7-1165G7, 16 GB RAM, integrated graphics, CPU only, 4 threads, 31 sessions written twice per model):

| Model | Download (once) | Time per session | Memory while writing | A day's 31 sessions |
|---|---|---|---|---|
| Qwen 3.5 0.8B | 0.5 GB | 1.2-1.3 s | about 1.1 GB | about 40 s |
| Qwen 3.5 2B | 1.3 GB | 2.1-2.2 s | about 2.0 GB | about 65-70 s |

So the whole day's searches take about a minute of background work.

**Still unproven (be careful in marketing):**

- The test that passed the judges used a large AI model as the writer. The small on-device models have **not** been through the judge yet.
- In the benchmark the small models still made mistakes: the 0.8B often wrote search URLs instead of searches, the 2B sometimes put the persona's name into a search or wrote "best X for beginners", and both sometimes returned no searches for a session. The prompt and settings need tuning before release.
- One simulated install, one run per judge, and the writer and judges so far come from the same model family. A judge from another family should confirm it.
- The shipped app has no model pinned, so it still uses templates until a small model passes the gate.

**Safe to say today:** "In our test, an AI judge picked out template-generated fake searches almost perfectly (0.95 on a 0-to-1 detection score), but couldn't tell AI-written ones from the real owner's (score 0.00, chance level). Elsewise writes them with a small AI that runs entirely on your computer, so your real searches never leave it and no one else holds the list of fake ones."

**Not yet safe to say:** that the shipped product passes the judge, or any detection numbers for the small on-device models.
