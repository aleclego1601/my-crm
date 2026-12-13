import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { supabase } from "@/lib/supabase/server";
import { loadInteractions, loadLinks, loadPersons, loadReferenceDate, loadSegments } from "@/lib/data";
import { evaluate, type Criteria } from "@/lib/segments";
import { evaluateTrigger, triggerSummary, TRIGGER } from "@/lib/trigger";
import { SSOT_PARAGRAPH } from "@/lib/ssot";
import { Bar, Button, Card, ErrorBox, Flash, Loading, PageHeader, Stat } from "@/components/ui";
import { date, eur, num, pct } from "@/lib/format";
import { STAGES, stageOf } from "@/lib/lifecycle";
import { setReferenceDate } from "./actions";

export default function OverviewPage(props: PageProps<"/">) {
  return (
    <>
      <PageHeader title="Overview" subtitle="Live numbers computed from the CRM tables every time this page loads." />
      <Card title="Why we need a single source of truth" className="mb-6">
        <p className="text-sm leading-6 text-slate-700">{SSOT_PARAGRAPH}</p>
      </Card>
      <Suspense fallback={<Loading />}>
        <OverviewData searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

type Dq = {
  active_persons: number; raw_rows: number; with_usable_email: number; with_consent: number; reachable: number;
  rows_collapsed: number; persons_merged: number; unlinked_rows: number; rows_in_review: number; stale_24m: number;
};

async function OverviewData({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  await connection();
  const { msg } = await searchParams;
  const loaded = await (async () => {
    const [persons, interactions, links, segments, ref] = await Promise.all([loadPersons(), loadInteractions(), loadLinks(), loadSegments(), loadReferenceDate()]);
    const { data: dq, error } = await supabase().from("dq_summary").select("*").single();
    if (error) throw new Error(error.message);
    return { persons, interactions, links, segments, ref, dq: dq as Dq };
  })().catch((e: unknown) => e as Error);
  if (loaded instanceof Error) return <ErrorBox message={loaded.message} />;

  const { persons, interactions, links, segments, ref, dq } = loaded;
  const active = persons.filter((p) => !p.merged_into_person_id);
  const reachable = active.filter((p) => p.is_reachable);
  const revenue = active.reduce((s, p) => s + p.total_spend_eur, 0);
  const newPersonRows = links.filter((l) => l.match_method === "new_person").length;
  // a probable_name_dog row mints its own person_id until a human confirms the merge
  const reviewProbable = links.filter((l) => l.review_status === "needs_review" && l.match_method === "probable_name_dog").length;
  const reviewCross = links.filter((l) => l.review_status === "needs_review" && l.match_method === "cross_check_review").length;
  const provisional = links.filter((l) => l.match_method === "probable_name_dog" && l.review_status === "needs_review").length;
  const trig = triggerSummary(evaluateTrigger(persons, interactions, ref));
  const stages = STAGES.map((s) => ({ s: s.key, label: s.name, short: s.short, n: active.filter((p) => stageOf(p) === s.key).length }));
  const maxStage = Math.max(1, ...stages.map((x) => x.n));

  const quality = [
    { label: "Raw rows that were duplicates", value: dq.rows_collapsed, of: dq.raw_rows, hint: "collapsed into an existing person" },
    { label: "Persons with a usable email", value: dq.with_usable_email, of: dq.active_persons, hint: "valid after normalisation" },
    { label: "Persons with marketing consent", value: dq.with_consent, of: dq.active_persons, hint: "latest answer = yes" },
    { label: "Reachable persons", value: dq.reachable, of: dq.active_persons, hint: "consent + not suppressed + valid address" },
    { label: "Raw rows waiting for review", value: dq.rows_in_review, of: dq.raw_rows, hint: "probable or cross-check matches" },
    { label: "Persons with no visit in 24 months", value: dq.stale_24m, of: dq.active_persons, hint: "includes prospects who never visited" },
  ];

  return (
    <>
      <Flash msg={msg} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat
          label="Active unique persons"
          value={num(active.length)}
          hint={`from ${num(dq.raw_rows)} raw rows in 3 sources${provisional ? ` · includes ${provisional} provisional ${provisional === 1 ? "person" : "persons"} (probable match awaiting review)` : ""}`}
        />
        <Stat
          label="Raw rows resolved"
          value={`${num(links.length)} / ${num(dq.raw_rows)}`}
          hint={`${num(newPersonRows)} new_person + ${num(provisional)} provisional = ${num(newPersonRows + provisional)} person_ids · ${num(dq.rows_collapsed)} rows joined an existing person · ${num(dq.persons_merged)} merged ids`}
        />
        <Stat label="Reachable" value={num(reachable.length)} hint={`${pct(reachable.length, active.length)} of active persons`} />
        <Stat label="Total revenue" value={eur(revenue)} hint="completed services only" />
        <Stat label="Needs review" value={num(dq.rows_in_review)} hint={<>{reviewProbable} probable_name_dog · {reviewCross} cross_check_review · <Link href="/identity#review" className="link">open the queue</Link></>} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="Lifecycle stage">
          <ul className="space-y-3">
            {stages.map(({ s, label, short, n }) => (
              <li key={s}>
                <div className="flex justify-between text-sm">
                  <span><Link href={`/contacts?stage=${s}`} className="link">{label}</Link> <span className="text-xs text-slate-500">{short}</span></span>
                  <span className="tabular-nums text-slate-600">{n}</span>
                </div>
                <Bar value={n} max={maxStage} tone="bg-amber-500" />
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">Every active person is in exactly one stage. <Link href="/segments" className="link">What each stage gets</Link>.</p>
        </Card>

        <Card title="Segments (live)">
          <ul className="divide-y divide-slate-100">
            {segments.filter((s) => s.is_preset).map((s) => {
              const r = evaluate(persons, s.criteria as Criteria);
              return (
                <li key={s.segment_id} className="flex items-center justify-between py-2 text-sm">
                  <Link href={`/segments#${(s.criteria as Criteria).stage && s.is_preset ? `stage-${(s.criteria as Criteria).stage}` : `seg-${s.segment_id}`}`} className="link">{s.name}</Link>
                  <span className="tabular-nums">
                    <strong>{r.reachable.length}</strong> <span className="text-slate-500">reachable of {r.gross.length}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card title="New Customers · welcome journey (live)">
          <p className="text-sm font-medium text-slate-800">{TRIGGER.name}</p>
          <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
            <div className="rounded bg-emerald-50 p-2"><dt className="text-xs text-slate-500">Entered</dt><dd className="text-xl font-semibold">{trig.entered}</dd></div>
            <div className="rounded bg-slate-50 p-2"><dt className="text-xs text-slate-500">Waiting</dt><dd className="text-xl font-semibold">{trig.waiting}</dd></div>
            <div className="rounded bg-rose-50 p-2"><dt className="text-xs text-slate-500">Excluded</dt><dd className="text-xl font-semibold">{trig.excluded}</dd></div>
          </dl>
          <p className="mt-3 text-sm text-slate-600">
            Activated {trig.activated.entered} · Control {trig.control.entered}.{" "}
            <Link href="/segments#new-customers" className="link">See who and why</Link>
          </p>
        </Card>
      </div>

      <Card title="Data quality (each number with its denominator)" className="mt-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {quality.map((q) => (
            <div key={q.label}>
              <div className="flex justify-between text-sm">
                <span className="text-slate-700">{q.label}</span>
                <span className="tabular-nums font-medium">{q.value} / {q.of} ({pct(q.value, q.of)})</span>
              </div>
              <Bar value={q.value} max={q.of} />
              <p className="mt-1 text-xs text-slate-500">{q.hint}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Reference date" className="mt-6">
        <p className="text-sm text-slate-700">
          Recency, lifecycle, &quot;future booking&quot; and the welcome journey (day 21 / day 42) are computed against <strong>{date(ref)}</strong>. It is fixed so the synthetic
          scenarios stay stable; move it to see customers age.
        </p>
        <form action={setReferenceDate} className="mt-3 flex flex-wrap items-center gap-2">
          <input type="hidden" name="back" value="/" />
          <input type="date" name="reference_date" defaultValue={ref} className="input" />
          <Button>Set date</Button>
          <Button tone="secondary" name="today" value="true">Use today</Button>
        </form>
      </Card>
    </>
  );
}
