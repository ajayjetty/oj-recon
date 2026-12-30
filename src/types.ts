// Typed shapes used everywhere. Money is an integer count of minor units with an ISO currency.

export interface Money {
  minor: number; // signed integer; money into the bank account is positive
  currency: string; // ISO 4217, upper case
}

export type Side = "bank" | "ledger";

export interface Row {
  side: Side;
  id: string;
  file: string;
  line: number; // 1-based line in the source file, header is line 1
  date: string; // YYYY-MM-DD
  day: number; // days since 1970-01-01, for date math
  amount: Money;
  description: string; // as printed, never read by code to decide anything
  counterparty?: string;
  reference?: string;
}

export interface RowRef {
  side: Side;
  file: string;
  line: number;
  id: string;
}

export interface Rejected {
  side: Side;
  file: string;
  line: number;
  field: string;
  problem: string; // a fixed code, see ingest.ts
  raw: string;
}

export type MatchKind =
  | "exact"
  | "tolerance"
  | "one_to_many"
  | "many_to_one"
  | "amount_difference"
  | "reversal_pair_bank"
  | "reversal_pair_ledger";

export interface Proposal {
  pass: 1 | 2 | 3 | 4;
  kind: MatchKind;
  bank: Row[];
  ledger: Row[];
}

export interface Match {
  match_id: string;
  kind: MatchKind;
  pass: number;
  bank_rows: RowRef[];
  ledger_rows: RowRef[];
  bank_total: Money;
  ledger_total: Money;
  difference: Money; // bank_total minus ledger_total
  date_gap_days: number; // largest gap between any bank row and any ledger row
  decided_by: "code" | "model";
  model_evidence?: { bank_words: string; ledger_field: string; words_found_in_description: boolean };
}

export type MismatchKind =
  | "in_bank_not_ledger"
  | "in_ledger_not_bank"
  | "amount_difference"
  | "needs_review"
  | "rejected_row";

export interface Mismatch {
  kind: MismatchKind;
  rows: RowRef[];
  amount?: Money; // the open amount, or the difference for amount_difference
  match_id?: string;
  review?: { reason: ReviewReason; options: { option: number; kind: MatchKind; bank: string[]; ledger: string[] }[] };
  rejected?: { field: string; problem: string; raw: string };
}

export type ReviewReason =
  | "several_equal_answers"
  | "model_chose_none"
  | "model_pick_refused"
  | "too_many_options_to_list"
  | "model_error";

export interface Settings {
  date_window_days: number;
  amount_tolerance_minor: number;
  max_group_size: number;
  difference_max_pct: number;
}

export const DEFAULT_SETTINGS: Settings = {
  date_window_days: 5,
  amount_tolerance_minor: 0,
  max_group_size: 4,
  difference_max_pct: 3.5,
};
