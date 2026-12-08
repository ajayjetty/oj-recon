# Governance

- **Who can see what:** OJ Recon has no user accounts. It reads the files it is given and writes an output folder. Access is whatever the machine and folder allow. Put it behind your own access controls.
- **What leaves the machine:** nothing with the model off. With the model on, only the rows of ambiguous groups (listed in `DEPLOY.md`) go to the model vendor, and the trace lists exactly which rows were sent in each call.
- **Audit trail:** every run writes `trace.jsonl` (every step, every model call with its rows, picks, refusals, tokens and cost) and `matches.json` (every match with `decided_by` and the words the model quoted). Keep the output folder with the month's close.
- **Retention:** OJ Recon deletes nothing. Input files are only read. Retention of output folders is the firm's policy.
- **Business units:** each unit runs on its own files with its own settings file; runs do not share state.
- **Nothing is posted:** OJ Recon never writes to a ledger, a bank or any other system. A person books the fees, interest and corrections the report lists.
