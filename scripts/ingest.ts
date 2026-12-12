/**
 * Loads data/*.csv into Supabase and runs the identity rule on every row that has no link yet.
 * Run: npm run ingest      (reads .env.local; needs SUPABASE_SERVICE_ROLE_KEY)
 * Safe to run again: rows that already have a person_source_link are skipped.
 */
import { createClient } from "@supabase/supabase-js";
import { runPipeline } from "../lib/pipeline";
import { supabaseDb } from "../lib/db-supabase";
import { readAllCsv } from "./read-csv";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}

runPipeline(supabaseDb(createClient(url, key, { auth: { persistSession: false } })), readAllCsv())
  .then(() => console.log("\ndone. Open the app: Overview and Identity & Sources show the result."))
  .catch((e) => {
    console.error("\nINGEST FAILED:", e.message);
    process.exit(1);
  });
