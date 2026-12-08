# Metrics

Every figure here comes from a run whose output is in `eval/results/`. The pass rule was written in `docs/EVALUATION.md` before any run.

## Read this first: what these numbers do and do not show

- The data is made up by `eval/make.ts`, written by the same author as the engine. The held-out set uses a different seed, different counts, a different month and a different bank layout (debit and credit columns, DD/MM/YYYY dates), but the same kinds of events. The numbers show the engine does what it was designed to do on those kinds of events. They do not show how it does on a real bank's exports, which has not been measured.
- The held-out set was run once, on commit 67eed98.

## 2026-12-08, held-out set (176 bank lines, 183 ledger entries, 150 groups), commit 67eed98

| | Baseline: exact amount and date | Engine, model off | Engine, Claude Opus 5.5 |
|---|---|---|---|
| Wrong matches | 0 | 0 | 0 |
| Group precision | 1.000 | 1.000 | 1.000 |
| Groups found (recall) | 63 of 150 (0.420) | 134 of 150 (0.893) | 150 of 150 (1.000) |
| Open rows listed with the right kind | 22 of 22 | 22 of 22 | 22 of 22 |
| Fee and charge differences right to the cent | not found | 16 of 16 | 16 of 16 |
| Undecidable rows left for a person | 0 of 8 (listed as open) | 8 of 8 | 8 of 8 |
| Unreadable row reported with its line | 1 of 1 | 1 of 1 | 1 of 1 |
| Rows sent to review | 0 | 40 | 8 |
| Cross-currency matches | 0 | 0 | 0 |
| Totals check | holds | holds | holds |
| Model calls, tokens, cost | none | none | 10 calls, 10,021 in, 1,064 out, $0.0614 |

**Pass rule result: PASSED.** Precision 1.000 (rule: at least 0.98); recall 1.000 (at least 0.95); open-row recall 1.000 (1.00); difference accuracy 1.000 (1.00); totals hold and 0 cross-currency matches; model-on recall 1.000 at least model-off 0.893, and model-off above the baseline's 0.420; cost $0.0614 (under $2.00). Model off on its own meets rules 1, 3, 4 and 5.

## 2026-12-08, development set (113 typed bank lines plus 1 unreadable, 119 ledger entries, 97 groups)

| | Baseline | Engine, model off | Engine, Claude Opus 5.5 |
|---|---|---|---|
| Wrong matches | 0 | 0 | 0 |
| Groups found | 42 of 97 | 87 of 97 | 97 of 97 |
| Open rows listed | 14 of 14 | 14 of 14 | 14 of 14 |
| Differences right | not found | 11 of 11 | 11 of 11 |
| Undecidable rows left for a person | 0 of 4 | 4 of 4 | 4 of 4 |
| Model cost | none | none | 6 calls, 6,016 in, 652 out, $0.0371 |

On the development set, every one of the model's 10 picks quoted words that appear in the bank description (for example `DEP REF 1268` read as reference INV-1268, `KSTRN LBS` read as Kestrin Labs). For the one group with no clue (two lines reading only `COUNTER DEPOSIT`), the model picked nothing and said why.

## Totals

Real-model cost for this version: $0.0985 (dev $0.0371 plus held-out $0.0614), key gQAA, Claude Opus 5.5 at effort medium.

## Free tests

`npm test`: 13 of 13 pass (2026-12-08), no key, no network to a model.

## Not measured yet

- Real bank exports (any bank's real CSV layout, real description styles).
- Volumes above about 200 lines a side (see `docs/SCALING.md`).
- Other models or an open model through the `Chooser` interface.
