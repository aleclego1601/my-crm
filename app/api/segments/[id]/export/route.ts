import { loadCampaigns, loadInteractions, loadPersons, loadReferenceDate, loadSegments } from "@/lib/data";
import { buildPolicy } from "@/lib/contact-policy";
import { evaluateTrigger } from "@/lib/trigger";
import { evaluate, type Criteria } from "@/lib/segments";
import { STAGE_BY_KEY, stageOf } from "@/lib/lifecycle";

/** CSV of the members of a segment who can get the message NOW (consent + contact rules): only what a campaign tool needs. */
export async function GET(_req: Request, ctx: RouteContext<"/api/segments/[id]/export">) {
  try {
    const { id } = await ctx.params;
    const [segments, persons, interactions, ref, { campaigns, messages }] = await Promise.all([loadSegments(), loadPersons(), loadInteractions(), loadReferenceDate(), loadCampaigns()]);
    const seg = segments.find((s) => String(s.segment_id) === id);
    if (!seg) return new Response("Segment not found", { status: 404 });
    const policy = buildPolicy({ persons, segments, triggerRows: evaluateTrigger(persons, interactions, ref), campaigns, messages });
    const reachable = policy.split(evaluate(persons, seg.criteria as Criteria).reachable, { kind: "segment", segmentId: Number(seg.segment_id), name: seg.name }).ready;
    const cols = ["person_id", "full_name", "consent_channel", "email_norm", "phone_norm", "stage", "recency_days"] as const;
    const esc = (v: unknown) => {
      const s = v == null ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    // only the address for the channel they consented to
    const rows = reachable.map((p) =>
      cols.map((c) => esc(c === "email_norm" && p.consent_channel === "whatsapp_sms" ? null : c === "phone_norm" && p.consent_channel === "email" ? null : c === "stage" ? STAGE_BY_KEY[stageOf(p)].name : p[c])).join(","),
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
