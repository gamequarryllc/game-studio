# Adversary harness

Our own detectors try to tell persona searches apart from real human searches. If they can, a platform can too, so the generator gets fixed and the harness runs again (the red team loop). Everything runs offline on files on your computer. Nothing is uploaded, and we never test against Google's, Meta's or Cloudflare's live systems.

## Run it

```
pip install scikit-learn numpy
node analysis/harness/simulate.mjs --installs 20 --days 28 --out personas.jsonl
python3 analysis/harness/harness.py --personas personas.jsonl --takeout MyActivity.json --real-before YYYY-MM-DD --out harness-out
```

`--takeout` is your own Google search history: [Google Takeout](https://takeout.google.com) → deselect all → My Activity → only Search → JSON. `--aol FILE` takes an AOL-format TSV instead (research only; never shipped). Without either, only the sanity checks run.

Set `--real-before` to the day you installed Elsewise, so its own searches (which also land in your Google history) are not counted as real. `--real-after` limits the real side to recent years. One person's history is held out by calendar quarter in cross-validation, the way installs are. `simulate.mjs --user-style FILE` takes the four averages the extension measures from your history (see `extension/engine/userStyle.js`), to test persona searches as they would be on your computer. Run it with `TZ=<your zone>` (for example `TZ=America/Chicago`), because the harness compares hours of the day and your Takeout times are in UTC.

## Attackers

| | What it looks at | Pass (proposal) |
|---|---|---|
| A1 query | One search at a time: length, word rarity, digits, question form, unknown words; plus a wording model on character n-grams | AUC ≤ 0.60 and ≤ 10% of persona searches caught at 1% false positives |
| A2 session | A whole session: number of searches, overlap between consecutive searches, gaps, timer regularity, hour | Same |
| A3 clustering | One real person's week mixed with one install's week, clustered by wording | The cluster holding the real person is ≤ 60% real |
| A5 copyable pool | Share of persona searches that appear word for word in another install | Under 5%, to be re-based on the real cross-user share |
| Sanity | The same detectors against crude TrackMeNot-style fakes (random words on a timer) | Must be caught with AUC > 0.90, or the detectors are too weak to trust |

Training and testing are split by install (or by real user), so a detector can't win by memorising one install's quirks.

The report lists the features each detector leaned on. Those map to generator rules in the [research register](research-register.md), which is where fixes go.

## Results log

| Date | Persona data | Real data | Result |
|---|---|---|---|
| 2026-12-05 | 20 installs × 28 days, 11,348 searches | none yet | Sanity passed (A1 AUC 0.985, A2 1.0). A5: 39% of persona searches appear in another install, mostly short common searches. A1-A3 against real searches not run yet |
| 2026-12-05 (round 3) | 20 installs × 28 days, ~11,300 searches | one volunteer's own search history, kept on their side; only detector scores recorded here | Fails. Query detector AUC 0.91-0.99, session detector 0.62-0.87; clustering passes. Persona wording didn't follow population habits (no one-word searches); fixed with population defaults plus on-device style matching. Main remaining tell: persona topics come from a public catalog |
| 2026-12-05 (round 4) | 20 installs × 28 days, ~11,100 searches; simulator now times typing, results-page scanning, page loads and Back like the runtime | same volunteer, recent years | Query detector AUC 0.93 (suggestion picks can't be simulated offline, so not reflected), session detector 0.61 (gate 0.60), clustering passes. Hour features are partly a time-zone artefact: run simulate.mjs with `TZ=` set to the volunteer's zone |
