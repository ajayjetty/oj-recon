// The run trace: one JSON line per step, written as the run goes.
import { appendFileSync, writeFileSync } from "node:fs";

export interface TraceEvent {
  step: string;
  [k: string]: unknown;
}

export class Trace {
  readonly events: TraceEvent[] = [];
  readonly file: string | undefined;
  constructor(file?: string) {
    this.file = file;
    if (file) writeFileSync(file, "");
  }
  add(e: TraceEvent): void {
    const line = { at: new Date().toISOString(), ...e };
    this.events.push(line);
    if (this.file) appendFileSync(this.file, JSON.stringify(line) + "\n");
  }
}
