# OJ Recon

**Bank and ledger reconciliation with typed money.** Give it a bank statement and a ledger as CSV files. It matches the bank lines to the ledger entries and lists every mismatch with the file and line it came from: what is in the bank and not the ledger, what is in the ledger and not the bank, what matched with a fee or charge taken off, and what a person needs to choose.

All matching and all money math are plain code over whole minor units (cents) and typed dates. A model is used for one thing only: when two pairings are equal on amount and date, it reads the messy bank descriptions to say which is which, and code re-checks every pick. With the model off, those rows go to a person. **It posts nothing to any ledger.**

OJ Recon is an open-source project from OpenJetty, under the MIT licence.

## Measured results

On a made-up held-out set of 176 bank lines and 183 ledger entries (150 true groups), run once on 2026-12-08:

| | Exact amount and date only | OJ Recon, model off | OJ Recon, Claude Opus 5.5 |
|---|---|---|---|
| Groups found | 63 of 150 | 134 of 150 | 150 of 150 |
| Wrong matches | 0 | 0 | 0 |
| Open rows listed | 22 of 22 | 22 of 22 | 22 of 22 |
| Fees and charges right to the cent | none found | 16 of 16 | 16 of 16 |
| Cost | $0 | $0 | $0.06 |

The data is made up by the same author as the engine, from the same kinds of events in a different month and layout. Real bank exports have not been measured. Details and the pass rule written before the run: [METRICS.md](METRICS.md), [docs/EVALUATION.md](docs/EVALUATION.md).

## Install (about 2 minutes)

You need Node 22.18 or newer and git.

```bash
git clone <this repository> oj-recon
```

```bash
cd oj-recon && npm install
```

```bash
npm test
```

## Use

```bash
node src/cli.ts --bank data/demo/bank.csv --ledger data/demo/ledger.csv --settings data/demo/settings.json --out out/demo
```

It writes four files to the `--out` folder:

| File | What it holds |
|---|---|
| `report.md` | The mismatches in plain words, grouped by kind, and the totals by currency |
| `mismatches.csv` | One line per mismatched row: kind, side, file, line, id, amount, detail |
| `matches.json` | Every match and mismatch, typed: rows, totals, difference, days apart, decided by code or model |
| `trace.jsonl` | Every step of the run ([docs/TRACE.md](docs/TRACE.md)) |

To have the model read descriptions for the rows that tie, set `ANTHROPIC_API_KEY` and add `--model claude-opus-5-5`. Only the rows of tied groups are sent.

### The local page

```bash
npm run demo
```

Then open http://127.0.0.1:4317/. It loads the made-up demo files; press Reconcile. You can paste your own CSV files and settings.

### Settings

`settings.json` names your columns and the matching rules:

```json
{
  "bank": { "columns": { "id": "TxnId", "date": "Posted", "description": "Details", "debit": "Debit", "credit": "Credit" }, "date_format": "DD/MM/YYYY", "currency": "USD" },
  "ledger": { "columns": { "id": "entry_id", "date": "date", "description": "memo", "counterparty": "counterparty", "reference": "reference", "amount": "amount", "currency": "currency" }, "date_format": "YYYY-MM-DD" },
  "matching": { "date_window_days": 5, "amount_tolerance_minor": 0, "max_group_size": 4, "difference_max_pct": 3.5 }
}
```

- Amounts: one signed column, or debit and credit columns. `(1,234.56)` and `-1,234.56` both read as negative. Set `"decimal": ","` for `1.234,56`. Money into the bank is positive on both sides; set `"flip_sign": true` on a ledger that records it the other way. Indian grouping (such as `1,23,456.00`) is not supported yet and is rejected as `not_a_figure` (#24).
- Dates: `YYYY-MM-DD`, `YYYY/MM/DD`, `DD/MM/YYYY`, `MM/DD/YYYY`, `DD.MM.YYYY` or `DD-MM-YYYY`. The format is never guessed.
- `amount_tolerance_minor`: how many minor units (cents) apart two amounts may be and still match. `difference_max_pct`: the largest fee or charge, as a percent of the ledger amount, for a match with a difference.

## How it works

1. Read both files; type every amount and date; report any row that cannot be read, with its line.
2. Four passes over the open rows, same currency and same sign only: one to one within the tolerances; one bank line equal to several ledger entries, or the reverse; one to one where the bank side is lower by a fee or charge; a payment and its return on the same side.
3. Proposals that share a row form a group. If one answer covers the most rows, code takes it. If several answers tie, the descriptions decide (model on) or a person does (model off).
4. Totals check: every row is in exactly one place, and for each currency all = matched + open + review.

Full steps: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Each layer of the enterprise standard: [docs/LAYERS.md](docs/LAYERS.md).

## What it does not do

- It does not post, book or change anything in any ledger or bank.
- It does not convert currencies; rows in different currencies never match.
- It does not read PDF statements (turn them into rows first).
- The model never computes or changes an amount or a date, and is never asked to pair rows on its own.
- No user accounts or access control; run it behind your own.

## Cost

Model off: $0. Model on: about $0.006 per tied group, about $0.03 to $0.04 per 100 bank lines on the test sets. [docs/COST.md](docs/COST.md).

## More

[docs/DEPLOY.md](docs/DEPLOY.md) (your own servers, another or an open model) · [docs/SCALING.md](docs/SCALING.md) · [docs/GOVERNANCE.md](docs/GOVERNANCE.md) · [STATUS.md](STATUS.md) · [CHANGELOG.md](CHANGELOG.md)

Contact: hello@openjetty.ai
