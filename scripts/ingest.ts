/**
 * Loads data/*.csv into Supabase and runs identity resolution.
 * Run: npm run ingest      (reads .env.local; needs SUPABASE_SERVICE_ROLE_KEY)
 *
 * Safe to run as many times as you like: rows that are already linked are skipped.
 */
import { createClient } from "@supabase/supabase-js";
import { runPipeline, type Db } from "../lib/pipeline";
import { readAllCsv } from "./read-csv";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}
const sb = createClient(url, key, { auth: { persistSession: false } });

const fail = (what: string, error: { message: string } | null) => {
  if (error) throw new Error(`${what}: ${error.message}`);
};

const db: Db = {
  async selectAll(table, columns) {
    // Supabase returns at most 1000 rows per request, so we page through.
    const out: Record<string, unknown>[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(table).select(columns).range(from, from + 999);
      fail(`select ${table}`, error);
      out.push(...((data ?? []) as unknown as Record<string, unknown>[]));
      if (!data || data.length < 1000) break;
    }
    return out;
  },
  async insertIgnore(table, rows, conflict) {
    const { error } = await sb.from(table).upsert(rows, { onConflict: conflict, ignoreDuplicates: true });
    fail(`insert ${table}`, error);
  },
  async upsert(table, rows, conflict) {
    const { error } = await sb.from(table).upsert(rows, { onConflict: conflict });
    fail(`upsert ${table}`, error);
  },
  async insertReturningIds(table, rows, idColumn) {
    const { data, error } = await sb.from(table).insert(rows).select(idColumn);
    fail(`insert ${table}`, error);
    return ((data ?? []) as unknown as Record<string, number>[]).map((r) => Number(r[idColumn]));
  },
  async insert(table, rows) {
    const { error } = await sb.from(table).insert(rows);
    fail(`insert ${table}`, error);
  },
  async rpc(fn, args) {
    const { error } = await sb.rpc(fn, args);
    fail(`rpc ${fn}`, error);
  },
};

runPipeline(db, readAllCsv())
  .then(() => console.log("\ndone. Open the app and check the Identity and Data quality pages."))
  .catch((e) => {
    console.error("\nINGEST FAILED:", e.message);
    process.exit(1);
  });
