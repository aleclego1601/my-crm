import type { SupabaseClient } from "@supabase/supabase-js";
import type { Db, Row } from "./pipeline";

/** The pipeline's Db interface on top of a Supabase client (use the SECRET key: it writes). */
export function supabaseDb(sb: SupabaseClient): Db {
  const fail = (what: string, error: { message: string } | null) => {
    if (error) throw new Error(`${what}: ${error.message}`);
  };
  return {
    async select(table, columns = "*", eq) {
      const out: Row[] = [];
      for (let from = 0; ; from += 1000) {
        let q = sb.from(table).select(columns);
        if (eq) q = q.match(eq);
        const { data, error } = await q.range(from, from + 999);
        fail(`select ${table}`, error);
        out.push(...((data ?? []) as unknown as Row[]));
        if (!data || data.length < 1000) return out;
      }
    },
    async insert(table, row) {
      const { data, error } = await sb.from(table).insert(row).select().single();
      fail(`insert ${table}`, error);
      return data as Row;
    },
    async insertIgnore(table, rows, conflict) {
      if (!rows.length) return;
      const { error } = await sb.from(table).upsert(rows, { onConflict: conflict, ignoreDuplicates: true });
      fail(`insert ${table}`, error);
    },
    async update(table, values, eq) {
      const { error } = await sb.from(table).update(values).match(eq);
      fail(`update ${table}`, error);
    },
    async rpc(fn, args) {
      const { error } = await sb.rpc(fn, args);
      fail(`rpc ${fn}`, error);
    },
  };
}
