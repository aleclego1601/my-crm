import { Suspense } from "react";
import { connection } from "next/server";
import { supabase } from "@/lib/supabase/server";
import { Card, ErrorBox, Loading, PageHeader } from "@/components/ui";
import { num, pct } from "@/lib/format";

export default function QualityPage() {
  return (
    <>
      <PageHeader
        title="Data quality"
        subtitle="Six numbers, each computed live from the database (view dq_summary in supabase/schema.sql), each shown with its denominator. A figure without its denominator is decoration."
      />
      <Suspense fallback={<Loading />}>
        <Quality />
      </Suspense>
    </>
  );
}

async function Quality() {
  await connection();
  const loaded = await (async () => {
    const { data: d, error } = await supabase().from("dq_summary").select("*").single();
    if (error) throw new Error(error.message);
    const N = Number(d.active_contacts);
    const S = Number(d.total_source_rows);
    const metrics = [
      {
        label: "Contacts with a usable email",
        value: d.with_usable_email, total: N, of: "active contacts",
        why: "Caps every email audience we will ever build. The rest are vet-only families known by phone, plus rows where the email was malformed.",
        action: "Identity capture at the vet desk: ask for an email in exchange for digital vaccination reminders.",
        sql: "select count(*) from contact_profile where email_norm is not null",
      },
      {
        label: "Contacts with consent (any channel)",
        value: d.with_consent, total: N, of: "active contacts",
        why: "Caps it again, and legally this is the real ceiling. Email reachable (consent + address): " + num(d.email_reachable) + ".",
        action: "Add the consent question to the shop till receipt flow, which today never asks.",
        sql: "select count(*) from contact_profile where consent_email or consent_sms",
      },
      {
        label: "Duplicates found and merged",
        value: d.source_rows_collapsed, total: S, of: "source rows",
        why: `${num(S)} source rows collapse into ${num(N)} real people. ${num(d.contacts_merged)} contacts were merged by the phone rule and ${num(d.exact_duplicate_rows)} rows were exact duplicates.`,
        action: "This is what the CRM bought on day one: every count by system overstated the customer base.",
        sql: "select count(*) from contact_source_link  -  select count(*) from contact_profile",
      },
      {
        label: "Source rows left unresolved",
        value: Number(d.unlinked_source_rows) + Number(d.pending_review_rows), total: S, of: "source rows",
        why: `${num(d.unlinked_source_rows)} rows have no link at all and ${num(d.pending_review_rows)} sit in the review queue: they have a provisional contact but we cannot yet say who they are.`,
        action: "Clear the review queue weekly; each decision is logged and reversible.",
        sql: "(total source rows - linked rows) + (select count(*) from review_queue where status = 'pending')",
      },
      {
        label: "Contacts with no interaction in 24 months",
        value: d.stale_24m, total: N, of: "active contacts",
        why: "Our stale base: people we store but who have not come back in two years.",
        action: "One last re-permission / win-back attempt, then archive.",
        sql: "select count(*) from contact_profile where last_interaction_at < now() - interval '24 months'",
      },
      {
        label: "Contacts reachable on no channel",
        value: d.reachable_on_no_channel, total: N, of: "active contacts",
        why: "No email consent with an address and no SMS consent with a phone: we pay to store them and cannot talk to them.",
        action: "Service messages only. Ask for consent at their next visit.",
        sql: "select count(*) from contact_profile where not email_reachable and not sms_reachable",
      },
    ];
    return { metrics };
  })().catch((e: unknown) => e as Error);
  if (loaded instanceof Error) return <ErrorBox message={loaded.message} />;
  const { metrics } = loaded;
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {metrics.map((m) => (
        <Card key={m.label}>
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{m.label}</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-3xl font-semibold tabular-nums">{num(m.value)}</span>
            <span className="text-sm text-slate-500">of {num(m.total)} {m.of}</span>
          </div>
          <div className="text-lg font-medium text-amber-700">{pct(Number(m.value), m.total)}</div>
          <p className="mt-2 text-sm text-slate-700">{m.why}</p>
          <p className="mt-2 text-sm text-slate-700"><strong>So what:</strong> {m.action}</p>
          <code className="mt-3 block whitespace-pre-wrap rounded bg-slate-100 p-2 text-[11px] text-slate-600">{m.sql}</code>
        </Card>
      ))}
    </div>
  );
}
