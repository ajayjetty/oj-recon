# Cost

## Measured (2026-12-08, Claude Opus 5.5, effort medium)

| Set | Bank lines | Model calls | Tokens in / out | Cost |
|---|---|---|---|---|
| Development | 114 | 6 | 6,016 / 652 | $0.0371 |
| Held-out | 176 | 10 | 10,021 / 1,064 | $0.0614 |

About $0.006 per ambiguous group, and about $0.03 to $0.04 per 100 bank lines on these sets. Cost depends on how many groups tie on amount and date, not on the number of rows: rows settled by code cost nothing.

## How to cut it

1. **Model off:** $0. Ambiguous rows go to review for a person; on the held-out set that was 40 rows out of 359.
2. **A smaller model:** set `--model claude-haiku-5-5` or `claude-sonnet-5-5`. Not measured yet; run `node eval/run.ts --set dev --model <name>` before relying on it.
3. **Batching:** groups are independent, so a month-end run can go through the batch endpoint at half price (not built in v0.1).
4. **Prompt caching:** the system prompt is the same on every call; caching it saves on input tokens once it passes the model's minimum cacheable size (not used in v0.1, the prompt is short).
5. **A local or open model:** write a `Chooser` (see `DEPLOY.md`); every pick is still re-checked by code.
