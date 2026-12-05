# Adversary harness

Our own detectors try to tell persona searches apart from real human searches. If they can, a platform can too, so the generator gets fixed and the harness runs again (the red team loop). Everything runs offline on files on your computer. Nothing is uploaded, and we never test against Google's, Meta's or Cloudflare's live systems.

## Run it

```
pip install scikit-learn numpy
node analysis/harness/simulate.mjs --installs 20 --days 28 --out personas.jsonl
python3 analysis/harness/harness.py --personas personas.jsonl --takeout MyActivity.json --real-before YYYY-MM-DD --out harness-out
```

`--takeout` is your own Google search history: [Google Takeout](https://takeout.google.com) → deselect all → My Activity → only Search → JSON. `--aol FILE` takes an AOL-format TSV instead (research only; never shipped). Without either, only the sanity checks run.

Set `--real-before` to the day you installed Elsewise, so its own searches (which also land in your Google history) are not counted as real. `--real-after` limits the real side to recent years. One person's history is held out by calendar quarter in cross-validation, the way installs are. `simulate.mjs --user-style FILE` takes the four averages the extension measures from your history (see `extension/engine/userStyle.js`), to test persona searches as they would be on your computer.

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
| 2026-12-05 (round 3) | 20 installs × 28 days, ~11,300 searches | one real Takeout history, cut at install day; all years (~1,500 searches) and 2024 on (~340) | Fails. Before: A1 AUC 0.99 (all) / 0.93 (recent), A2 0.87 / 0.70. A3 passes (purity 0.20 / 0.18). Tells: no one-word searches, too many capitals, few questions, session gaps and hours. After one-word, lowercase and question forms matched to the user's style: A1 0.98 / 0.91, A2 0.80 / 0.62, A3 still passes. The rest is wording: persona topics come from a public catalog, so a detector trained on it plus the user's history still separates them |
