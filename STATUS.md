# Status

**OJ Recon 0.1.0, 2026-12-08**

| Item | State |
|---|---|
| Built | Engine, CLI, local page, scorer, baseline, golden sets |
| Free tests | 13 of 13 pass |
| Real-model test | PASSED on the held-out set, $0.0985 in all (see METRICS.md) |
| Hand test | Not done. Ajay's to do: `npm run demo`, then open http://127.0.0.1:4317/ and press Reconcile on the demo files |
| Real bank data | Not tested |
| Repo | Private at ajayjetty/oj-recon. Public only on Ajay's yes |

**Open:**
- Measure on real bank CSV exports.
- Sliding date window for large files (docs/SCALING.md).
- A smaller model's results, measured before any switch.

**Only Ajay decides:** making the repo public; any blog post about it.
