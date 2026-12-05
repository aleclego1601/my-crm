import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { parse } from "csv-parse/sync";
import { SOURCES, type RawRow } from "../lib/sources";
import type { CsvInput } from "../lib/pipeline";
import type { SourceName } from "../lib/resolve";

/** Reads a CSV exactly as it is: no trimming, empty cells become "" (never guessed). */
export function readCsv(path: string): RawRow[] {
  return parse(readFileSync(path, "utf8"), { columns: true, skip_empty_lines: true, trim: false }) as RawRow[];
}

export function readAllCsv(dataDir = join(process.cwd(), "data")): CsvInput {
  const sources = {} as Record<SourceName, RawRow[]>;
  for (const s of SOURCES) {
    const p = join(dataDir, s.file);
    if (!existsSync(p)) throw new Error(`missing ${p}. Run "npm run generate" first.`);
    sources[s.name] = readCsv(p);
  }
  const dogs = join(dataDir, "shelter_dogs.csv");
  return { sources, shelterDogs: existsSync(dogs) ? readCsv(dogs) : [] };
}
