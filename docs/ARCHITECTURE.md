# Architecture

OJ Recon matches bank statement lines to ledger entries and lists every mismatch with the rows it came from. The matching and all money math are plain code over typed amounts and dates. A model is used for one thing only: reading messy bank descriptions to choose between options the code has already proven equal on amount, currency and date. It posts nothing to any ledger.

## 1. The steps

```
 bank.csv ──┐
            ├─▶ [1 Read]──▶ [2 Type]──▶ [3 Passes 1..4]──▶ [4 Resolve groups]──▶ [5 Report]
 ledger.csv ┘     code        code         code               code, model           code
                                              │                    ▲
                                              └── ambiguous ───────┘
                                                  groups only
 every step ─────────────────────────────────────────────────────────▶ [6 Trace] trace.jsonl
```

| Step | What happens | Component | Store | Model |
|---|---|---|---|---|
| 1 Read | Each CSV row is read with its file name and line number. Headers are mapped by a column map (default names, or a map file). | `src/csv.ts`, `src/ingest.ts` | memory, raw files kept untouched | none |
| 2 Type | Amounts become integer minor units with an ISO currency (`{ minor: 123456, currency: "USD" }`), parsed from the text without floating point. Dates become ISO `YYYY-MM-DD` using the date format the user states; an ambiguous format is never guessed. Debit and credit columns, `(1,234.56)` negatives and thousands separators are handled. A row that fails typing is reported as a rejected row with its line, never dropped. | `src/money.ts`, `src/dates.ts`, `src/ingest.ts` | memory | none |
| 3 Passes | Four passes over the rows still open, in order. Each pass makes proposals (a set of bank rows, a set of ledger rows) that satisfy its typed rule. | `src/passes.ts` | memory | none |
| 4 Resolve | Proposals that share a row form a group. A group with one way to cover the most rows is accepted by code. A group with several equal ways is ambiguous: with the model on, the model picks options and code re-checks every pick; with the model off, the rows are reported as "needs review" with every option listed. | `src/resolve.ts`, `src/model.ts` | memory | Claude Opus 5.5 (only for ambiguous groups) |
| 5 Report | Writes `matches.json` (typed), `mismatches.csv` (one line per mismatch row) and `report.md` (plain words). Totals are recomputed from the rows and checked: bank total = matched bank + open bank; same for the ledger. | `src/report.ts` | output folder | none |
| 6 Trace | Every step writes one JSON line: step, pass, inputs and outputs counts, schema checks, the model, tokens and cost of each call. | `src/trace.ts` | `trace.jsonl` in the output folder | none |

## 2. The four passes (all typed, no words read)

Every pass compares only rows of the same currency and the same sign (money in with money in, money out with money out), and only rows not taken by an earlier pass.

| Pass | Rule | Example |
|---|---|---|
| 1 one-to-one | amounts differ by at most `amount_tolerance_minor` (0 means equal), dates by at most `date_window_days`. Labelled `exact` when the date and amount are the same, `tolerance` otherwise. Exact and tolerance pairs are judged together, so a same-day pair cannot take a row that a near-day pair also needs; that case is a group with two answers (step 4). | bank 2026-03-04 -1,200.00 USD against ledger 2026-03-04; a check that clears 2 days later |
| 2 groups | one bank line = sum of 2 to `max_group_size` ledger entries (one-to-many), or one ledger entry = sum of several bank lines (many-to-one), all dates within the window, sum within the amount tolerance | a batch deposit of three customer receipts |
| 3 difference | one bank line and one ledger entry where the bank side is lower (money in arrives smaller, money out leaves larger) by at most `difference_max_pct` of the ledger amount, dates within the window. Accepted as a match WITH a typed difference, and listed as a mismatch (fee, short payment or bank charge) | card settlement 970.00 against a 1,000.00 sale |
| 4 reversal | two open rows on the same side whose amounts sum to zero, dates within the window | a payment out and its return, neither in the ledger |

Rows left open after the four passes are listed as "in bank, not in ledger" or "in ledger, not in bank". Rows of different currencies never match; currency conversion is not done.

## 3. Resolving a group (step 4)

1. Proposals that share any row are one group (connected parts of a graph whose nodes are rows).
2. For each group, code lists every set of non-overlapping proposals that covers the most rows.
3. Exactly one such set: accepted, `decided_by: "code"`.
4. More than one set: the group is ambiguous. The amounts and dates cannot tell the options apart, only the descriptions can.
   - Model off: every row in the group is reported as `needs_review` with each option listed. Nothing is guessed.
   - Model on: the model gets the rows (id, date, amount, description, and the ledger's counterparty and reference) and the numbered options, and returns the options to accept with the words in the bank description that support each. Code checks that each chosen option exists, that the chosen options do not overlap, and that each satisfies its pass rule. A pick that fails a check is refused and the rows go to `needs_review` with the reason. The quoted words are kept in the match for the reviewer to read; the code notes whether they appear in the description but does not decide on them.
5. Rows in an ambiguous group are held out of later passes so a later pass cannot take them by a weaker rule.

## 4. Typed output

`matches.json`:

```json
{
  "matches": [{
    "match_id": "M0007", "kind": "one_to_many", "pass": 3,
    "bank_rows": [{ "file": "bank.csv", "line": 9, "id": "B0008" }],
    "ledger_rows": [{ "file": "ledger.csv", "line": 12, "id": "L0011" }, { "file": "ledger.csv", "line": 13, "id": "L0012" }],
    "bank_total": { "minor": 450000, "currency": "USD" },
    "ledger_total": { "minor": 450000, "currency": "USD" },
    "difference": { "minor": 0, "currency": "USD" },
    "date_gap_days": 1,
    "decided_by": "code"
  }],
  "mismatches": [{ "kind": "in_bank_not_ledger", "rows": [ ... ], "amount": { "minor": -1500, "currency": "USD" } }],
  "totals": { ... }, "settings": { ... }
}
```

Mismatch kinds: `in_bank_not_ledger`, `in_ledger_not_bank`, `amount_difference`, `needs_review`, `rejected_row`. Match kinds: `exact`, `tolerance`, `one_to_many`, `many_to_one`, `amount_difference`, `reversal_pair_bank`, `reversal_pair_ledger`.

## 5. What it does not do

- It posts nothing and writes nothing to any ledger or bank.
- It does not convert currencies.
- It does not read PDFs or scanned statements; statements come in as CSV (Reader can turn a PDF into rows first).
- The model never computes or changes an amount or a date.
