import { supabase, fetchAll } from "@/lib/supabase/server";
import { applyCriteria, audienceView, sanitizeCriteria, type Channel } from "@/lib/segments";

/**
 * CSV export of a segment. Only the fields a campaign needs:
 * the CRM id (to match results back), the first name (to personalise) and the
 * address for the channel. Nothing else leaves the CRM: no surname, no city,
 * no spend, no dog data, no other channel's address.
 *
 * Same rule + same consent-filtered view as the on-screen count, so they always agree.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const channel: Channel = url.searchParams.get("channel") === "sms" ? "sms" : "email";
  let criteria: unknown = {};
  try {
    criteria = JSON.parse(url.searchParams.get("criteria") ?? "{}");
  } catch {
    return new Response("Invalid criteria", { status: 400 });
  }
  const c = sanitizeCriteria(criteria);
  const address = channel === "sms" ? "phone_norm" : "email_norm";
  let rows: Record<string, string | number | null>[];
  try {
    const sb = supabase();
    rows = await fetchAll<Record<string, string | number | null>>((a, b) =>
      applyCriteria(sb.from(audienceView(channel)).select(`contact_id,first_name,${address}`), c).order("contact_id").range(a, b),
    );
  } catch (e) {
    return new Response(`Export failed: ${(e as Error).message}`, { status: 500 });
  }
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ["contact_id", "first_name", channel === "sms" ? "phone" : "email"];
  const body = rows.map((r) => [r.contact_id, r.first_name, r[address]].map(esc).join(",")).join("\n");
  const name = (url.searchParams.get("name") ?? "segment").replace(/[^a-z0-9-]+/gi, "-").toLowerCase();
  return new Response(`${header.join(",")}\n${body}\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
