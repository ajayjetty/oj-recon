# Evaluation

Written 2026-12-08, before any data was made and before any run. The pass rule below is fixed; results are added under "Results" and never change the rule.

## Golden data sets

- **Source:** made up by `eval/make.ts` from a fixed seed. Made-up companies, made-up amounts. No real bank, no real person, no real account.
- **Licence:** MIT, same as the code.
- **Sets:**
  - `data/dev/` development set, used while building. May be run many times.
  - `data/heldout/` held-out set, a different seed and different counts. Run once per engine version for the record.
  - `data/demo/` a small set for the hand test page.
- **How the answers were made:** by construction. The generator first writes the true events (a sale paid by card, a batch deposit of three receipts, a bank fee never booked, a payment and its return, two invoices of the same amount paid in the same week by different customers, and so on), then writes the bank lines and ledger entries those events produce, and writes the answer key from the events. The key is a list of groups: kind, bank row ids, ledger row ids, and the expected difference in minor units; plus the list of rows that should be reported as open, with their kind.
- **Messy descriptions:** bank descriptions are written the way banks print them: upper case, cut to a fixed width, vowels dropped from names, bank codes in front (for example `ACH CR QLLFTHR SPPLS INV1043`). Ledger rows carry a clean counterparty and reference.

## What is scored (typed fields only)

The scorer compares typed fields: sets of row ids, the match kind, and integer minor-unit amounts. It never compares words.

1. **Group recall:** share of answer-key groups found with exactly the same bank row set and ledger row set.
2. **Group precision:** share of produced matches that are exactly an answer-key group. A wrong match is worse than an open row, so precision is reported first.
3. **Open-row recall:** share of rows the key says are open (in bank only, in ledger only) that the report lists as open with the same kind.
4. **Difference accuracy:** for `amount_difference` groups, the produced difference equals the key's difference to the minor unit.
5. **Money check:** for every run, bank total = matched bank total + open bank total, and the same for the ledger, recomputed from the rows. Any failure is a fail.
6. **Cross-currency matches:** count of matches with rows in two currencies. Must be zero.
7. **Undecidable rows:** the key lists rows that no reader could pair (two plain deposits of the same amount, two receipts of that amount, nothing in the text). The right output is `needs_review`. Any match made on them counts as a wrong match in precision.
8. **Kind agreement:** for groups found, the share whose kind equals the key's kind. Reported, not part of the pass rule.
9. **Needs review:** count of rows sent to review. Rows in review are not counted as matched; they count against recall, not against precision.

## Baseline

**Exact amount and exact date, one-to-one, first found.** For each bank line in file order, take the first open ledger entry with the same currency, the same amount and the same date. This is the simplest rule a spreadsheet lookup does.

A second comparison is the engine with the model off (code only), to show what the model adds on its own.

## The pass rule (fixed before any run)

On the held-out set, the engine with the model on passes when ALL hold:

1. Group precision is at least 0.98.
2. Group recall is at least 0.95.
3. Open-row recall is 1.00: every row that is truly open is listed.
4. Difference accuracy is 1.00.
5. The money check holds on every run, and there are zero cross-currency matches.
6. Group recall with the model on is at least the group recall with the model off (the model does no harm), and the group recall with the model off is above the baseline's.
7. The real-model run costs under $2.00 in total, measured from the token counts the API returns.

The engine with the model off must meet rules 1, 3, 4 and 5 on its own (it may leave ambiguous rows in review, so rule 2 does not apply to it).

## Tests that cost nothing

`npm test` runs the free tests with no key and no network: money parsing, date parsing, each pass, the group resolver, the scorer, the report totals, the web page, and a full run of the dev set with the model off.

## Results

**2026-12-08, commit 67eed98, held-out set run once: PASSED.** Failures: none. Precision 1.000, recall 150 of 150, open-row recall 22 of 22, differences 16 of 16, 8 of 8 undecidable rows left for review, totals hold, 0 cross-currency matches, cost $0.0614. Model off: recall 134 of 150 with 0 wrong matches. Baseline: recall 63 of 150. Full tables and the development-set run in `METRICS.md`; raw scores in `eval/results/`.

Limit of this result: the sets are made up by the same author as the engine, from the same kinds of events. Real bank exports are not measured.
