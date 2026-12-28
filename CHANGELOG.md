# Changelog

## Unreleased

- Fixed: a negative figure in a debit or credit column lost its sign, so a reversed deposit was read as money in. The row is now rejected as `negative_figure` (#5).

## 0.1.0 (2026-12-08)

First version.

- Reads a bank CSV and a ledger CSV with a column map: one signed amount column or debit and credit columns, any of six stated date formats, per-row or per-file currency. Unreadable rows are reported with file, line, field and problem.
- Typed money (integer minor units with ISO currency) and typed dates throughout; no floating point.
- Four passes: one-to-one within amount tolerance and date window; one-to-many and many-to-one sums; matches where the bank side is lower by a fee or charge, with the typed difference; reversal pairs on one side.
- Ambiguous groups go to a person, or, with the model on, the model reads the descriptions and code re-checks every pick.
- Outputs: `matches.json`, `mismatches.csv`, `report.md`, `trace.jsonl`, with a totals check that every row is in exactly one place.
- Local page for hand checks; 13 free tests; made-up golden sets (dev, held-out, demo) with answer keys.
