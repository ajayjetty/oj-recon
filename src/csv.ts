// A small RFC 4180 reader: quoted fields, doubled quotes, commas and line breaks inside quotes.
// Each record keeps the line number it starts on.

export interface CsvRecord {
  line: number;
  cells: string[];
  problem?: "stray_quote" | "unclosed_quote";
}

export function parseCsv(text: string): CsvRecord[] {
  const out: CsvRecord[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let closed = false;
  let problem: CsvRecord["problem"];
  let line = 1;
  let startLine = 1;
  const s = text.startsWith("\ufeff") ? text.slice(1) : text;
  const push = () => {
    const rec: CsvRecord = { line: startLine, cells };
    if (problem) rec.problem = problem;
    out.push(rec);
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; }
        else { quoted = false; closed = true; }
      } else {
        if (ch === "\n") line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      if (cell === "" && !closed) quoted = true;
      else { problem ??= "stray_quote"; cell += ch; }
    }
    else if (ch === ",") { cells.push(cell); cell = ""; closed = false; }
    else if (ch === "\r") continue;
    else if (ch === "\n") {
      cells.push(cell);
      if (!(cells.length === 1 && cells[0] === "" && !problem)) push();
      cells = []; cell = ""; closed = false; problem = undefined; line++; startLine = line;
    } else {
      if (closed) problem ??= "stray_quote";
      cell += ch;
    }
  }
  if (quoted) problem ??= "unclosed_quote";
  if (cell !== "" || cells.length > 0 || problem) { cells.push(cell); push(); }
  return out;
}
