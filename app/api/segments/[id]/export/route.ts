import { loadPersons, loadSegments } from "@/lib/data";
import { evaluate, type Criteria } from "@/lib/segments";

/** CSV of the REACHABLE members of a segment: only what a campaign tool needs, and only people who said yes. */
export async function GET(_req: Request, ctx: RouteContext<"/api/segments/[id]/export">) {
  try {
    const { id } = await ctx.params;
    const [segments, persons] = await Promise.all([loadSegments(), loadPersons()]);
    const seg = segments.find((s) => String(s.segment_id) === id);
    if (!seg) return new Response("Segment not found", { status: 404 });
    const { reachable } = evaluate(persons, seg.criteria as Criteria);
    const cols = ["person_id", "full_name", "consent_channel", "email_norm", "phone_norm", "lifecycle_stage", "recency_days"] as const;
    const esc = (v: unknown) => {
      const s = v == null ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    // only the address for the channel they consented to
    const rows = reachable.map((p) =>
      cols.map((c) => esc(c === "email_norm" && p.consent_channel === "whatsapp_sms" ? null : c === "phone_norm" && p.consent_channel === "email" ? null : p[c])).join(","),
    );
    const body = [cols.join(","), ...rows].join("\n") + "\n";
    const file = seg.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return new Response(body, {
      headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${file}.csv"`, "cache-control": "no-store" },
    });
  } catch (e) {
    return new Response(`Export failed: ${(e as Error).message}`, { status: 500 });
  }
}
