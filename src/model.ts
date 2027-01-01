// The only place a model is used: choosing between options that code has already proven equal on
// currency, amount and date. The model reads the descriptions; code checks every pick afterwards.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { formatMoney } from "./money.ts";
import type { Proposal, Row } from "./types.ts";

export interface ChoiceRequest {
  rows: Row[];
  options: { option: number; proposal: Proposal }[];
}

export interface ChoiceReply {
  picks: { option: number; bank_words: string; ledger_field: string }[];
  none_reason: string | null;
  usage: { model: string; input_tokens: number; output_tokens: number; cost_usd: number | null } | null;
  schema_ok: boolean;
  schema_problem?: string;
}

export interface Chooser {
  name: string;
  choose(req: ChoiceRequest): Promise<ChoiceReply>;
}

// Model off: nothing is chosen, every ambiguous row goes to review.
export const noModel: Chooser = {
  name: "none",
  async choose() {
    return { picks: [], none_reason: "model off", usage: null, schema_ok: true };
  },
};

const Reply = z.object({
  picks: z.array(z.object({
    option: z.number().int(),
    bank_words: z.string(),
    ledger_field: z.string(),
  })),
  none_reason: z.string().nullable(),
});

const SYSTEM = `You help reconcile a bank statement with a ledger.
Code has already found that several ways of pairing these rows are equally good on currency, amount and date. Only the bank descriptions and the ledger's counterparty, reference and memo can tell them apart.
Bank descriptions are printed the way banks print them: upper case, cut short, vowels often dropped from names (for example "QLLFTHR SPPLS" for Quillfeather Supplies), invoice numbers with or without a dash.
Pick an option only when the bank description itself names the same counterparty or the same reference as the ledger row in that option. Copy the exact words from the bank description that show it into bank_words, and name the ledger field and value they match into ledger_field (for example "reference INV-1043").
Never pick on date closeness or amount: those are already equal across the options. If a description does not name the counterparty or reference, do not pick for it. Picked options must not share a row. If you pick nothing, say why in none_reason.`;

// Prices per million tokens, from the published price list on 2026-12-08.
const PRICES: Record<string, { input: number; output: number }> = {
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};
export function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
): number | null {
  const price = PRICES[model];
  return price
    ? (inputTokens * price.input + outputTokens * price.output) / 1e6
    : null;
}

function describe(req: ChoiceRequest): string {
  const row = (r: Row) => r.side === "bank"
    ? `${r.id} | ${r.date} | ${formatMoney(r.amount)} | "${r.description}"`
    : `${r.id} | ${r.date} | ${formatMoney(r.amount)} | counterparty: ${r.counterparty ?? "not stated"} | reference: ${r.reference ?? "not stated"} | memo: ${r.description || "not stated"}`;
  const bank = req.rows.filter((r) => r.side === "bank").map(row).join("\n");
  const ledger = req.rows.filter((r) => r.side === "ledger").map(row).join("\n");
  const opts = req.options.map((o) => `option ${o.option}: bank ${o.proposal.bank.map((r) => r.id).join(" + ") || "none"} with ledger ${o.proposal.ledger.map((r) => r.id).join(" + ") || "none"}`).join("\n");
  return `Bank lines:\n${bank}\n\nLedger entries:\n${ledger}\n\nOptions:\n${opts}`;
}

export function anthropicChooser(model = "claude-opus-5-5", effort: "low" | "medium" | "high" = "medium"): Chooser {
  const client = new Anthropic();
  return {
    name: model,
    async choose(req) {
      const res = await client.messages.parse({
        model,
        max_tokens: 16000,
        system: SYSTEM,
        output_config: { effort, format: zodOutputFormat(Reply) },
        messages: [{ role: "user", content: describe(req) }],
      });
      const usage = {
        model,
        input_tokens: res.usage.input_tokens,
        output_tokens: res.usage.output_tokens,
        cost_usd: estimateCostUsd(
          model,
          res.usage.input_tokens,
          res.usage.output_tokens,
        ),
      };
      if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens" || res.parsed_output == null) {
        return { picks: [], none_reason: null, usage, schema_ok: false, schema_problem: `stop_reason ${res.stop_reason}` };
      }
      return { ...res.parsed_output, usage, schema_ok: true };
    },
  };
}
