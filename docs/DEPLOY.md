# Running on your own machines

OJ Recon is a command and a small local page. There is no hosted service.

## Needs

- Node 22.18 or newer (it runs the TypeScript files directly, no build step).
- Two runtime packages: `@anthropic-ai/sdk` (only used when the model is on) and `zod`.

## Install

```bash
git clone <this repository> oj-recon
```

```bash
cd oj-recon && npm install
```

## Run with no data leaving the machine

Leave out `--model`. Every step runs locally; rows the amounts and dates cannot settle go to review for a person.

```bash
node src/cli.ts --bank bank.csv --ledger ledger.csv --settings settings.json --out out
```

## Run with the model

Set `ANTHROPIC_API_KEY` and add `--model claude-opus-5-5`. Only the rows of ambiguous groups are sent: for each, the bank lines' id, date, amount and description, and the ledger entries' id, date, amount, counterparty, reference and memo.

## Use another model, or an open model inside your network

The model sits behind one interface, `Chooser` in `src/model.ts`: it receives the rows and numbered options and returns the options to accept with the words that support them. Write a `Chooser` for your own runtime (for example an open model served inside your network) and pass it to `reconcile`. Every pick is re-checked by code the same way, so the same free tests run unchanged (`npm test` uses stand-in choosers, no model).

## The local page

```bash
node web/server.ts --port 4317
```

It listens on 127.0.0.1 only. It has no accounts and no access control; put it behind your own controls before sharing it.
