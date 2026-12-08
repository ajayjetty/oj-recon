# Reading the run trace

Every run writes `trace.jsonl` in its output folder: one JSON object per line, in the order the steps ran.

| `step` | What it records |
|---|---|
| `read` | One per side: file, rows typed, rows rejected, header problems. A header problem stops the run with a plain message. |
| `settings` | The matching settings used and the model (`none` when off). |
| `pass` | One per pass (1 to 4): open rows on each side before the pass, proposals made, proposals accepted by code, ambiguous groups. |
| `model` | One per ambiguous group: the rows, the number of options, whether the reply passed the schema check, the picks with the words quoted, the reason when none was picked, which picks were accepted, which were refused and why, and the model, tokens and cost of that call. With the model off it records `none` and no picks. |
| `review` | A group whose options were too many to list, held for a person. |
| `totals` | The totals check: per currency, all = matched + open + review on both sides, and whether every row is in exactly one place. |

To see why two rows were matched, find the match in `matches.json` (it has `pass`, `kind` and `decided_by`), then the `pass` line for that pass, and, if `decided_by` is `model`, the `model` line listing those row ids.

Quick look:

```bash
cat out/trace.jsonl | node -e 'process.stdin.on("data", d => d.toString().trim().split("\n").forEach(l => { const e = JSON.parse(l); console.log(e.step, e.pass ?? "", e.rows ?? "", e.accepted ?? "") }))'
```
