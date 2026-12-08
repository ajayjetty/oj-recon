// Makes the golden sets: made-up bank statements, made-up ledgers and their answer keys.
// Every company, amount and reference is invented. The answers come from construction:
// the true events are written first, then the rows they produce, then the key.
// Usage: node eval/make.ts   (writes data/dev, data/heldout, data/demo)
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

type Side = "bank" | "ledger";
interface Row {
  side: Side;
  date: string; // ISO
  minor: number; // signed, money in is positive
  currency: string;
  bankText?: string;
  counterparty?: string;
  reference?: string;
  memo?: string;
  tag: number; // event-local index, replaced by id
  id?: string;
  malformed?: boolean;
}
interface KeyGroup { kind: string; bank: number[]; ledger: number[]; difference_minor: number }
interface Key {
  groups: { kind: string; bank: string[]; ledger: string[]; difference_minor: number }[];
  open: { kind: "in_bank_not_ledger" | "in_ledger_not_bank"; id: string }[];
  review: string[];
  rejected: { file: string; line: number }[];
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COMPANIES = [
  "Quillfeather Supplies", "Brannock & Vale", "Tarnwell Logistics", "Ostrella Foods", "Kestrin Labs",
  "Marrowby Print", "Halvenor Systems", "Pellucid Garden Co", "Dunmere Freight", "Corvane Studio",
  "Selbourne Tiles", "Wrenfield Dental", "Ashgrove Tooling", "Fennick Coffee", "Lumarra Textiles",
  "Ivelle Pharmacy", "Rookhaven Builders", "Starbeck Electrical", "Tolliver Bakery", "Vantry Outfitters",
];

// How a bank prints a name: upper case, vowels after the first letter dropped, cut short.
function bankName(name: string, width: number): string {
  const words = name.toUpperCase().replace(/&/g, "").split(/\s+/).filter(Boolean);
  const squeezed = words.map((w) => w[0] + w.slice(1).replace(/[AEIOU]/g, "")).join(" ");
  return squeezed.slice(0, width).trim();
}

function iso(day: number, month: number, year = 2026): string {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.toISOString().slice(0, 10);
}

interface SetSpec {
  name: string;
  seed: number;
  month: number;
  counts: Record<string, number>;
  bankFormat: "plain" | "debit_credit";
  amountTolerance: number;
  malformed: boolean;
}

function makeSet(spec: SetSpec) {
  const r = rng(spec.seed);
  const pick = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)];
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const used = new Set<number>();
  const amount = (lo: number, hi: number): number => {
    for (;;) {
      const m = int(lo * 100, hi * 100);
      if (!used.has(m)) { used.add(m); return m; }
    }
  };
  let invoiceNo = int(1000, 1400);
  let billNo = int(200, 400);
  let checkNo = int(3100, 3300);
  const rows: Row[] = [];
  const groups: KeyGroup[] = [];
  const open: { kind: "in_bank_not_ledger" | "in_ledger_not_bank"; tag: number }[] = [];
  const review: number[] = [];
  let tag = 0;
  const add = (row: Omit<Row, "tag">): number => { rows.push({ ...row, tag: ++tag }); return tag; };
  const cur = "USD";
  const lastDay = new Date(Date.UTC(2026, spec.month, 0)).getUTCDate();
  const day = (lo = 1, hi = lastDay - 6) => int(lo, hi);

  const receiptRow = (d: number, cp: string, minor: number, ref: string) =>
    add({ side: "ledger", date: iso(d, spec.month), minor, currency: cur, counterparty: cp, reference: ref, memo: `Receipt ${ref}` });
  const payRow = (d: number, cp: string, minor: number, ref: string) =>
    add({ side: "ledger", date: iso(d, spec.month), minor, currency: cur, counterparty: cp, reference: ref, memo: `Payment ${ref}` });
  const bankRow = (d: number, minor: number, text: string) =>
    add({ side: "bank", date: iso(d, spec.month), minor, currency: cur, bankText: text.slice(0, 40) });

  const n = (k: string) => spec.counts[k] ?? 0;

  // 1. Exact: same day, same amount.
  for (let i = 0; i < n("exact"); i++) {
    const cp = pick(COMPANIES); const d = day();
    if (r() < 0.5) {
      const m = amount(80, 6000); const ref = `INV-${invoiceNo++}`;
      const l = receiptRow(d, cp, m, ref);
      const b = bankRow(d, m, `ACH CR ${bankName(cp, 14)} ${ref.replace("-", "")}`);
      groups.push({ kind: "exact", bank: [b], ledger: [l], difference_minor: 0 });
    } else {
      const m = -amount(80, 6000); const ref = `BILL-${billNo++}`;
      const l = payRow(d, cp, m, ref);
      const b = bankRow(d, m, `ACH DB ${bankName(cp, 14)} ${ref.slice(5)}`);
      groups.push({ kind: "exact", bank: [b], ledger: [l], difference_minor: 0 });
    }
  }
  // 2. Date lag: the bank posts 1 to 4 days later. Checks clear later.
  for (let i = 0; i < n("lag"); i++) {
    const cp = pick(COMPANIES); const d = day(); const lag = int(1, 4);
    if (r() < 0.5) {
      const m = amount(80, 6000); const ref = `INV-${invoiceNo++}`;
      const l = receiptRow(d, cp, m, ref);
      const b = bankRow(d + lag, m, `MOBILE DEP ${bankName(cp, 12)}`);
      groups.push({ kind: "tolerance", bank: [b], ledger: [l], difference_minor: 0 });
    } else {
      const m = -amount(80, 6000); const chk = checkNo++;
      const l = payRow(d, cp, m, `CHK-${chk}`);
      const b = bankRow(d + lag, m, `CHECK ${chk}`);
      groups.push({ kind: "tolerance", bank: [b], ledger: [l], difference_minor: 0 });
    }
  }
  // 3. Rounding: one minor unit apart (only when the set's tolerance allows it).
  for (let i = 0; i < n("rounding"); i++) {
    const cp = pick(COMPANIES); const d = day(); const m = amount(200, 4000); const ref = `INV-${invoiceNo++}`;
    const l = receiptRow(d, cp, m, ref);
    const b = bankRow(d + int(0, 2), m - 1, `INTL CR ${bankName(cp, 12)} ${ref.slice(4)}`);
    groups.push({ kind: "tolerance", bank: [b], ledger: [l], difference_minor: -1 });
  }
  // 4. Batch deposit: one bank line holds 2 to 4 receipts.
  for (let i = 0; i < n("batch"); i++) {
    const k = int(2, 4); const d = day(1, lastDay - 8); const ls: number[] = []; let sum = 0;
    for (let j = 0; j < k; j++) {
      const m = amount(60, 2500); sum += m;
      ls.push(receiptRow(d + int(0, 2), pick(COMPANIES), m, `INV-${invoiceNo++}`));
    }
    used.add(sum);
    const b = bankRow(d + int(2, 4), sum, `DEPOSIT BATCH ${int(10, 99)} ${k} ITEMS`);
    groups.push({ kind: "one_to_many", bank: [b], ledger: ls, difference_minor: 0 });
  }
  // 5. Split payment: one bill paid by the bank in 2 or 3 transfers.
  for (let i = 0; i < n("split"); i++) {
    const cp = pick(COMPANIES); const d = day(1, lastDay - 8); const k = int(2, 3);
    const parts: number[] = []; let sum = 0;
    for (let j = 0; j < k; j++) { const m = amount(100, 2000); parts.push(m); sum += m; }
    used.add(sum);
    const ref = `BILL-${billNo++}`;
    const l = payRow(d, cp, -sum, ref);
    const bs = parts.map((m, j) => bankRow(d + j, -m, `WIRE OUT ${bankName(cp, 12)} PART ${j + 1}`));
    groups.push({ kind: "many_to_one", bank: bs, ledger: [l], difference_minor: 0 });
  }
  // 6. Card settlement: the processor keeps a fee of 1.5% to 3%.
  for (let i = 0; i < n("cardfee"); i++) {
    const d = day(); const gross = amount(300, 5000);
    const fee = Math.round(gross * (1.5 + r() * 1.5) / 100);
    used.add(gross - fee);
    const l = add({ side: "ledger", date: iso(d, spec.month), minor: gross, currency: cur, counterparty: "Card sales", reference: `CS-${iso(d, spec.month).slice(5)}`, memo: `Card sales ${iso(d, spec.month)}` });
    const b = bankRow(d + int(1, 2), gross - fee, `CARD SETTLE MRCH 4471 BATCH ${iso(d, spec.month).slice(5).replace("-", "")}`);
    groups.push({ kind: "amount_difference", bank: [b], ledger: [l], difference_minor: -fee });
  }
  // 7. Wire charge: the bank adds a charge to an outgoing wire.
  for (let i = 0; i < n("wirefee"); i++) {
    const cp = pick(COMPANIES); const d = day(); const m = amount(1000, 9000); const fee = pick([1500, 2500, 3000]);
    used.add(m + fee);
    const ref = `BILL-${billNo++}`;
    const l = payRow(d, cp, -m, ref);
    const b = bankRow(d + int(0, 1), -(m + fee), `WIRE OUT ${bankName(cp, 12)} INCL FEE`);
    groups.push({ kind: "amount_difference", bank: [b], ledger: [l], difference_minor: -fee });
  }
  // 8. Bank items never booked: service fee, interest.
  for (let i = 0; i < n("unbooked"); i++) {
    const b = r() < 0.6
      ? bankRow(day(lastDay - 3, lastDay), -amount(5, 45), pick(["MONTHLY SERVICE FEE", "ACCT MAINT FEE", "OVERDRAFT ITEM FEE"]))
      : bankRow(lastDay, amount(0.5, 30), "INTEREST PAID");
    open.push({ kind: "in_bank_not_ledger", tag: b });
  }
  // 9. Ledger items not yet in the bank: checks not cashed, deposits in transit.
  for (let i = 0; i < n("outstanding"); i++) {
    const cp = pick(COMPANIES); const d = day(lastDay - 3, lastDay);
    const l = r() < 0.5 ? payRow(d, cp, -amount(100, 4000), `CHK-${checkNo++}`) : receiptRow(d, cp, amount(100, 4000), `INV-${invoiceNo++}`);
    open.push({ kind: "in_ledger_not_bank", tag: l });
  }
  // 10. Bank reversal: a payment out and its return, neither booked.
  for (let i = 0; i < n("reversal_bank"); i++) {
    const cp = pick(COMPANIES); const d = day(); const m = amount(50, 1500);
    const b1 = bankRow(d, -m, `ACH DB ${bankName(cp, 12)} ${int(100, 999)}`);
    const b2 = bankRow(d + int(1, 3), m, `ACH RETURN R01 ${bankName(cp, 12)}`);
    groups.push({ kind: "reversal_pair_bank", bank: [b1, b2], ledger: [], difference_minor: 0 });
  }
  // 11. Returned customer payment: the ledger has the receipt, the bank has it and its return.
  for (let i = 0; i < n("returned"); i++) {
    const cp = pick(COMPANIES); const d = day(); const m = amount(100, 3000); const ref = `INV-${invoiceNo++}`;
    const l = receiptRow(d, cp, m, ref);
    const b1 = bankRow(d, m, `ACH CR ${bankName(cp, 14)} ${ref.slice(4)}`);
    const b2 = bankRow(d + int(2, 4), -m, `RETURNED ITEM NSF ${bankName(cp, 10)}`);
    groups.push({ kind: "exact", bank: [b1], ledger: [l], difference_minor: 0 });
    open.push({ kind: "in_bank_not_ledger", tag: b2 });
  }
  // 12. Ledger entry posted in error and reversed in the ledger; nothing in the bank.
  for (let i = 0; i < n("reversal_ledger"); i++) {
    const cp = pick(COMPANIES); const d = day(); const m = amount(50, 2500); const ref = `BILL-${billNo++}`;
    const l1 = payRow(d, cp, -m, ref);
    const l2 = add({ side: "ledger", date: iso(d + int(0, 3), spec.month), minor: m, currency: cur, counterparty: cp, reference: ref, memo: `Reversal of ${ref}` });
    groups.push({ kind: "reversal_pair_ledger", bank: [], ledger: [l1, l2], difference_minor: 0 });
  }
  // 13. Same amount, same week, two customers. Only the descriptions tell them apart, and the
  // dates point the wrong way: each bank line is nearer in date to the other customer's receipt.
  for (let i = 0; i < n("ambiguous"); i++) {
    const c1 = pick(COMPANIES);
    const cpB = pick(COMPANIES.filter((c) => c !== c1));
    const d = day(2, lastDay - 9); const m = amount(150, 3000);
    const ref1 = `INV-${invoiceNo++}`; const ref2 = `INV-${invoiceNo++}`;
    const l1 = receiptRow(d, c1, m, ref1);
    const l2 = receiptRow(d + 3, cpB, m, ref2);
    const style = int(0, 2);
    const text = (cp: string, ref: string) =>
      style === 0 ? `ACH CR ${bankName(cp, 14)} ${ref.replace("-", "")}`
      : style === 1 ? `ACH CR ${bankName(cp, 10)} PMT`
      : `DEP REF ${ref.slice(4)}`;
    const b1 = bankRow(d + 4, m, text(c1, ref1)); // pays l1, but is 1 day from l2
    const b2 = bankRow(d + 1, m, text(cpB, ref2)); // pays l2, but is 1 day from l1
    groups.push({ kind: "tolerance", bank: [b1], ledger: [l1], difference_minor: 0 });
    groups.push({ kind: "tolerance", bank: [b2], ledger: [l2], difference_minor: 0 });
  }
  // 14. Undecidable: two plain deposits of the same amount, two receipts of that amount,
  // and nothing in the bank text that says which is which. The right answer is review.
  for (let i = 0; i < n("undecidable"); i++) {
    const d = day(2, lastDay - 9); const m = amount(100, 900);
    const l1 = receiptRow(d, pick(COMPANIES), m, `INV-${invoiceNo++}`);
    const l2 = receiptRow(d + 1, pick(COMPANIES), m, `INV-${invoiceNo++}`);
    const b1 = bankRow(d + 2, m, "COUNTER DEPOSIT");
    const b2 = bankRow(d + 2, m, "COUNTER DEPOSIT");
    review.push(b1, b2, l1, l2);
  }
  // 15. Currency trap: the ledger booked an invoice in EUR, the bank received USD of the same
  // figure. No conversion is done, so both stay open.
  for (let i = 0; i < n("currency"); i++) {
    const cp = pick(COMPANIES); const d = day(); const m = amount(500, 3000);
    const l = add({ side: "ledger", date: iso(d, spec.month), minor: m, currency: "EUR", counterparty: cp, reference: `INV-${invoiceNo++}`, memo: "Receipt EUR invoice" });
    const b = bankRow(d, m, `INTL CR ${bankName(cp, 12)}`);
    open.push({ kind: "in_ledger_not_bank", tag: l });
    open.push({ kind: "in_bank_not_ledger", tag: b });
  }
  // 16. Malformed bank row: the amount column is unreadable. It must be reported, not dropped.
  let malformedTag = -1;
  if (spec.malformed) {
    malformedTag = add({ side: "bank", date: iso(day(), spec.month), minor: 0, currency: cur, bankText: "ADJUSTMENT SEE BRANCH", malformed: true });
  }

  // Order rows by date, then give ids and line numbers.
  const sortRows = (side: Side) =>
    rows.filter((x) => x.side === side).sort((a, b) => a.date.localeCompare(b.date) || a.tag - b.tag);
  const bank = sortRows("bank"); const ledger = sortRows("ledger");
  bank.forEach((x, i) => (x.id = `B${String(i + 1).padStart(4, "0")}`));
  ledger.forEach((x, i) => (x.id = `L${String(i + 1).padStart(4, "0")}`));
  const idOf = new Map(rows.map((x) => [x.tag, x.id!]));

  const money = (m: number) => {
    const s = (Math.abs(m) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return s;
  };
  const q = (s: string) => (/[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const dmy = (isoDate: string) => `${isoDate.slice(8, 10)}/${isoDate.slice(5, 7)}/${isoDate.slice(0, 4)}`;

  let bankCsv: string;
  if (spec.bankFormat === "plain") {
    bankCsv = "id,date,description,amount,currency\n" + bank.map((x) =>
      [x.id, x.date, q(x.bankText!), x.malformed ? "see branch" : q((x.minor < 0 ? "-" : "") + money(x.minor)), x.currency].join(",")).join("\n") + "\n";
  } else {
    bankCsv = "TxnId,Posted,Details,Debit,Credit\n" + bank.map((x) =>
      [x.id, dmy(x.date), q(x.bankText!), x.malformed ? "?" : x.minor < 0 ? q(money(x.minor)) : "", x.malformed ? "" : x.minor >= 0 ? q(money(x.minor)) : ""].join(",")).join("\n") + "\n";
  }
  const ledgerCsv = "entry_id,date,counterparty,reference,memo,amount,currency\n" + ledger.map((x) =>
    [x.id, x.date, q(x.counterparty!), x.reference, q(x.memo!), q(x.minor < 0 ? `(${money(x.minor)})` : money(x.minor)), x.currency].join(",")).join("\n") + "\n";

  const key: Key = {
    groups: groups.map((g) => ({ kind: g.kind, bank: g.bank.map((t) => idOf.get(t)!).sort(), ledger: g.ledger.map((t) => idOf.get(t)!).sort(), difference_minor: g.difference_minor })),
    open: open.map((o) => ({ kind: o.kind, id: idOf.get(o.tag)! })).sort((a, b) => a.id.localeCompare(b.id)),
    review: review.map((t) => idOf.get(t)!).sort(),
    rejected: malformedTag > 0 ? [{ file: "bank.csv", line: bank.findIndex((x) => x.tag === malformedTag) + 2 }] : [],
  };

  const settings = {
    bank: spec.bankFormat === "plain"
      ? { columns: { id: "id", date: "date", description: "description", amount: "amount", currency: "currency" }, date_format: "YYYY-MM-DD" }
      : { columns: { id: "TxnId", date: "Posted", description: "Details", debit: "Debit", credit: "Credit" }, date_format: "DD/MM/YYYY", currency: "USD" },
    ledger: { columns: { id: "entry_id", date: "date", description: "memo", counterparty: "counterparty", reference: "reference", amount: "amount", currency: "currency" }, date_format: "YYYY-MM-DD" },
    matching: { date_window_days: 5, amount_tolerance_minor: spec.amountTolerance, max_group_size: 4, difference_max_pct: 3.5 },
  };

  const dir = join("data", spec.name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "bank.csv"), bankCsv);
  writeFileSync(join(dir, "ledger.csv"), ledgerCsv);
  writeFileSync(join(dir, "settings.json"), JSON.stringify(settings, null, 2) + "\n");
  writeFileSync(join(dir, "key.json"), JSON.stringify(key, null, 2) + "\n");
  console.log(`${spec.name}: ${bank.length} bank lines, ${ledger.length} ledger entries, ${key.groups.length} groups, ${key.open.length} open rows, ${key.review.length} review rows`);
}

makeSet({
  name: "dev", seed: 20261208, month: 3, bankFormat: "plain", amountTolerance: 0, malformed: true,
  counts: { exact: 40, lag: 20, batch: 6, split: 4, cardfee: 8, wirefee: 3, unbooked: 4, outstanding: 6, reversal_bank: 2, returned: 2, reversal_ledger: 2, ambiguous: 5, undecidable: 1, currency: 1 },
});
makeSet({
  name: "heldout", seed: 77031, month: 5, bankFormat: "debit_credit", amountTolerance: 1, malformed: true,
  counts: { exact: 60, lag: 30, rounding: 4, batch: 10, split: 6, cardfee: 12, wirefee: 4, unbooked: 6, outstanding: 9, reversal_bank: 3, returned: 3, reversal_ledger: 2, ambiguous: 8, undecidable: 2, currency: 2 },
});
makeSet({
  name: "demo", seed: 4242, month: 9, bankFormat: "plain", amountTolerance: 0, malformed: false,
  counts: { exact: 8, lag: 4, batch: 2, split: 1, cardfee: 2, wirefee: 1, unbooked: 2, outstanding: 2, reversal_bank: 1, returned: 1, reversal_ledger: 1, ambiguous: 2, undecidable: 1, currency: 1 },
});
