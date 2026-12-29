// The hand-test page: a small server on this machine only (127.0.0.1). It runs the same engine
// as the command. Usage: node web/server.ts [--port 4317]
import { createServer, type IncomingMessage } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { runFiles, SetupError, type RunSettings } from "../src/run.ts";
import { anthropicChooser, noModel } from "../src/model.ts";
import { mismatchesCsv, reportMd } from "../src/report.ts";
import { Trace } from "../src/trace.ts";

const here = import.meta.dirname;
const root = join(here, "..");
const page = readFileSync(join(here, "index.html"), "utf8");

const body = (req: IncomingMessage): Promise<string> =>
  new Promise((ok, fail) => {
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => parts.push(c));
    req.on("end", () => ok(Buffer.concat(parts).toString("utf8")));
    req.on("error", fail);
  });

// The page is for this machine only: refuse a request whose Host is not the local address, and a request
// that a browser sends from another site (its Origin differs from the page's own address).
function fromThisPage(req: IncomingMessage): boolean {
  const host = req.headers.host ?? "";
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return false;
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  try { return new URL(origin).host === host; } catch { return false; }
}

export function makeServer() {
  return createServer(async (req, res) => {
    const send = (code: number, type: string, text: string) => { res.writeHead(code, { "content-type": type }); res.end(text); };
    try {
      if (!fromThisPage(req)) return send(403, "text/plain", "refused: this page only answers requests from itself");
      if (req.method === "GET" && req.url === "/") return send(200, "text/html; charset=utf-8", page);
      if (req.method === "GET" && req.url === "/api/demo-files") {
        const d = join(root, "data", "demo");
        return send(200, "application/json", JSON.stringify({
          bank: readFileSync(join(d, "bank.csv"), "utf8"),
          ledger: readFileSync(join(d, "ledger.csv"), "utf8"),
          settings: readFileSync(join(d, "settings.json"), "utf8"),
          model_available: Boolean(process.env.ANTHROPIC_API_KEY),
        }));
      }
      if (req.method === "POST" && req.url === "/api/run") {
        const input = JSON.parse(await body(req)) as { bank: string; ledger: string; settings: string; use_model?: boolean };
        const cfg = JSON.parse(input.settings) as RunSettings;
        if (input.use_model && !process.env.ANTHROPIC_API_KEY) return send(400, "application/json", JSON.stringify({ error: "The model needs ANTHROPIC_API_KEY set where the page runs." }));
        const trace = new Trace();
        const r = await runFiles({ text: input.bank, file: "bank.csv" }, { text: input.ledger, file: "ledger.csv" }, cfg, input.use_model ? anthropicChooser() : noModel, trace);
        return send(200, "application/json", JSON.stringify({ result: r, report: reportMd(r), csv: mismatchesCsv(r), trace: trace.events }));
      }
      send(404, "text/plain", "not found");
    } catch (e) {
      const msg = e instanceof SetupError || e instanceof SyntaxError ? e.message : "The run failed; see the server log.";
      if (!(e instanceof SetupError || e instanceof SyntaxError)) console.error(e);
      send(400, "application/json", JSON.stringify({ error: msg }));
    }
  });
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { port: { type: "string", default: "4317" } } });
  makeServer().listen(Number(values.port), "127.0.0.1", () => console.log(`OJ Recon page: http://127.0.0.1:${values.port}/`));
}
