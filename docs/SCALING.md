# Scaling

Measured today: about 115 bank lines and 120 ledger entries per set, one month, one account. Larger volumes are not measured yet; the points below come from how the code works.

| What grows | What breaks | Plan |
|---|---|---|
| Rows per run, 10x (about 1,000 a side) | Passes 1 and 3 compare every open bank line with every open ledger entry: 1 million comparisons, still well under a second. | None needed. |
| Rows per run, 100x (about 10,000 a side) | 100 million comparisons in passes 1 and 3, and the group pass searches subsets inside each date window, which grows with how many open rows share a window. | Sort each side by day and compare only within the date window (a sliding window), and bucket by currency and sign. Measure before and after on a made-up 10,000-row set. |
| Many equal amounts in one window (for example hundreds of identical subscription receipts) | Groups get large; the search for best answers can reach its step budget, and those rows go to review with the reason "too many possible pairings to list". | Split such groups by a typed key the ledger already has (customer reference), chosen by the user in settings. |
| Model calls | One call per ambiguous group, sequential. | Send groups in parallel within the vendor's rate limit, or through the batch endpoint for overnight runs at half price. |
| Users | The page is single-user and local. | Run the command from the firm's own scheduler; keep the page for hand checks. |
