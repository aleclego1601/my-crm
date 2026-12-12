import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parse } from "csv-parse/sync";
import { SOURCES, type RawRow, type SourceName } from "../lib/sources";
import type { PipelineInput } from "../lib/pipeline";

/** Reads a CSV exactly as it is: no trimming (the raw data stays raw). */
export function readCsv(path: string): RawRow[] {
  return parse(readFileSync(path, "utf8"), { columns: true, skip_empty_lines: true, trim: false }) as RawRow[];
}

export function readAllCsv(dataDir = join(process.cwd(), "data")): PipelineInput {
  const sources = {} as Record<SourceName, RawRow[]>;
  for (const s of SOURCES) {
    const p = join(dataDir, s.file);
    if (!existsSync(p)) throw new Error(`missing ${p}. Run "npm run generate" first.`);
    sources[s.name] = readCsv(p);
  }
  const opt = (f: string) => (existsSync(join(dataDir, f)) ? readCsv(join(dataDir, f)) : []);
  return { sources, dogNotes: opt("dog_notes.csv"), suppressions: opt("suppression_list.csv") };
}
