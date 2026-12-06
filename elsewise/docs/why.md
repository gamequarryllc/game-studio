# Why Elsewise works the way it does

A running log of the big design choices, the problem behind each one, and the evidence. Each entry links to where the numbers come from. Add an entry whenever a test result changes how Elsewise works.

Scores below come from the [adversary harness](adversary-harness.md): an AI judge reads a real person's search history with persona searches mixed in and tries to pick out the fakes. Youden's J is the share of fakes it catches minus the share of real searches it wrongly flags. 1.0 means every fake is caught, 0 means it is guessing. Our pass mark is 0.20 or lower. These are tests against our own judges, never against Google's or Meta's systems, so they show progress, not a guarantee. Elsewise never claims to be undetectable.

## 1. Persona searches are written by a small AI on your own computer

**Problem.** Template searches give themselves away. Even with real names, the user's own wording style and natural timing, they read like a catalogue ("best X for beginners", the same phrase weeks apart, tidy refinements). Next to a real person's terse, idiosyncratic searches, they stand out.

**Evidence.**
- Templates: the AI judge caught them almost every time. J was 0.90 to 0.98 across rounds 5 to 8, whatever we changed: topics, wording rules, names, even using the user's own topics.
- The same sessions with the searches written by a language model scored J -0.06, a pass. The judge flagged 5 of the person's real searches and none of the persona searches (round 8).
- A second judge we never tuned against built an ad profile from the mixed history. With templates, the profile was 6% persona and J was 0.93. With written searches, 62% of the profile's evidence came from personas and J was 0.00 (round 8b).

**Why on your computer.** The model sees your personas, never your searches, and nothing leaves your machine. There's no cloud service to trust or pay for. Elsewise downloads a small open model (Apache-2.0) and llama.cpp once, checks each file against a pinned SHA-256 checksum, and runs them at the lowest priority. There's nothing else to install: no Ollama, no account.

## 2. Noise lives inside your real browser, not a separate one

**Problem.** Noise from a separate browser or device builds a separate profile. Your real profile stays clean and readable.

**Choice.** Elsewise runs in your own browser profile and signed-in identity, so persona activity lands in the same profile that ad companies keep on you.

## 3. Personas are other versions of you, not strangers

**Problem.** A general AI chat, given nothing but a history file, spotted all five day-one persona searches and said "someone else is using your account" (round 5). Random people with random lives don't fit one account.

**Choice.** Personas share your region and life stage, with interests near, a bit further from, and now and then far from your own. They're plausible alternative selves (see [research register](research-register.md), "alternative-selves").

## 4. Interests grow from each other and develop over weeks

**Problem.** A new unrelated topic every session reads as noise. Real people go deep on a few things, and new interests grow out of old ones.

**Choice.** Each new interest grows from an existing one along a chain of plausible steps, persists with depth for weeks, and ramps in gradually.

## 5. Personas search for names they just read

**Problem.** Generic searches ("running shoes") stay generic. Real people search for the specific product, place or person they just read about.

**Evidence.** In search logs, 43% of the words people add to a search appeared earlier on a page or results page (Eickhoff, Dungs & Tran, SIGIR 2015).

**Choice.** Personas remember names from the pages they read and use them in later searches.

## 6. Volume starts at your own rate and grows slowly

**Problem.** Jumping to 20 searches a day on install day let the judge simply cut the history at that date (J 0.98, round 5).

**Choice.** "Natural" volume starts at your own search rate and grows to about 3 times it over 3 months, with bursty days like a real person's.

## 7. Noise stays in your browser history

**Problem.** Deleting noise from history sounds tidy, but with Chrome Sync on, the deletions reach your Google account and mark exactly which visits were noise (red team round 1).

**Choice.** History cleaning is off by default.

## 8. Personas keep their own schedule

**Choice.** Personas run at their own pace whatever you're doing. If they slowed down while you were active, their timing would depend on yours, which is a pattern in itself.

## 9. Lines Elsewise won't cross

No ad clicks (that's ad fraud), no purchases, sign-ups or form filling, no solving CAPTCHAs (it stops instead), no IP or fingerprint spoofing, and no tuning against Google's, Meta's or anyone's live detection systems. See [legal and safety](guardrails.md).

## 10. It measures itself, automatically

**Choice.** The extension reads your Google and Meta ad-profile pages on day 0 and then weekly, and reports how much of your profile still reflects your real interests. You never collect data by hand.

## 11. Every behaviour number has a source

**Choice.** Every timing, rate and probability is logged with its study, or marked as our own assumption, in the [research register](research-register.md). The tests fail if a number in the code has no entry.

## 12. The judges get harder every time we pass

**Problem.** Ad companies keep looking for new patterns, so passing one test once means little.

**Choice.** A ladder of judges, each seeing more: search text and times, then clicks, dwell time and sites, then months-long patterns, then a classifier trained on many installs. One or two judges are held out and never used for tuning, so we can't overfit the test (round 8b).
