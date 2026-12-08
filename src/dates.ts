// Dates are read with the format the user states. A format is never guessed from the data,
// because 03/04/2026 is March 4 in one country and April 3 in another.

export const DATE_FORMATS = ["YYYY-MM-DD", "YYYY/MM/DD", "DD/MM/YYYY", "MM/DD/YYYY", "DD.MM.YYYY", "DD-MM-YYYY"] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

export type DateResult = { ok: true; iso: string; day: number } | { ok: false; problem: "empty" | "wrong_shape" | "no_such_date" };

export function parseDate(raw: string, format: DateFormat): DateResult {
  const s = raw.trim();
  if (s === "") return { ok: false, problem: "empty" };
  const m = /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})$/.exec(s);
  if (!m) return { ok: false, problem: "wrong_shape" };
  let y: number, mo: number, d: number;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (format.startsWith("YYYY")) { if (m[1].length !== 4) return { ok: false, problem: "wrong_shape" }; [y, mo, d] = [a, b, c]; }
  else if (format.startsWith("DD")) { if (m[3].length !== 4) return { ok: false, problem: "wrong_shape" }; [d, mo, y] = [a, b, c]; }
  else { if (m[3].length !== 4) return { ok: false, problem: "wrong_shape" }; [mo, d, y] = [a, b, c]; }
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return { ok: false, problem: "no_such_date" };
  return { ok: true, iso: back.toISOString().slice(0, 10), day: Math.round(t / 86400000) };
}
