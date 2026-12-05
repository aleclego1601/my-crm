import { createClient } from "@supabase/supabase-js";

/**
 * Read-only client used by the pages. It uses the public anon (publishable) key,
 * so it can only do what the Row Level Security policies allow: SELECT.
 */
export function supabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY. Add them to .env.local (and to Vercel > Settings > Environment Variables).",
    );
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

/** Supabase returns at most 1000 rows per request: page through to get them all. */
export async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}
