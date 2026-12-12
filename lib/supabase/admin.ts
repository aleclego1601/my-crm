import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Privileged client (service role key). It bypasses Row Level Security, so it
 * may ONLY be imported from server code (server actions, route handlers).
 * The "server-only" import makes the build fail if a browser component imports it.
 */
export function supabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing SUPABASE_SERVICE_ROLE_KEY on the server.");
  return createClient(url, key, { auth: { persistSession: false } });
}
