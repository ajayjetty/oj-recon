// A small RFC 4180 reader: quoted fields, doubled quotes, commas and line breaks inside quotes.
// Each record keeps the line number it starts on.

export interface CsvRecord {
  line: number;
  cells: string[];
}

export function parseCsv(text: string): CsvRecord[] {
  const out: CsvRecord[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let startLine = 1;
  const s = text.startsWith("﻿") ? text.slice(1) : text;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else {
        if (ch === "\n") line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ",") { cells.push(cell); cell = ""; }
    else if (ch === "\r") continue;
    else if (ch === "\n") {
      cells.push(cell);
      if (!(cells.length === 1 && cells[0] === "")) out.push({ line: startLine, cells });
      cells = []; cell = ""; line++; startLine = line;
    } else cell += ch;
  }
  if (cell !== "" || cells.length > 0) { cells.push(cell); out.push({ line: startLine, cells }); }
  return out;
}
