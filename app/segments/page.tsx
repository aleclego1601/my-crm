import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { supabase } from "@/lib/supabase/server";
import { countSegment, describe, type Criteria, type Channel } from "@/lib/segments";
import { Badge, Card, ErrorBox, Loading, PageHeader } from "@/components/ui";
import { num, date } from "@/lib/format";

export default function SegmentsPage() {
  return (
    <>
      <PageHeader
        title="Segments"
        subtitle="A segment is a rule, not a list. Each one below is stored as criteria (JSON) and re-run every time you open this page: the counts are live."
      >
        <Link href="/segments/new" className="rounded-md bg-amber-600 px-4 py-2 text-sm font-medium text-white">+ New segment</Link>
      </PageHeader>
      <Suspense fallback={<Loading />}>
        <SegmentList />
      </Suspense>
    </>
  );
}

async function SegmentList() {
  await connection();
  const loaded = await (async () => {
    const sb = supabase();
    const { data, error } = await sb.from("segment").select("*").order("is_preset", { ascending: false }).order("segment_id");
    if (error) throw new Error(error.message);
    const counts = await Promise.all((data ?? []).map((s) => countSegment(sb, s.channel as Channel, s.criteria as Criteria)));
    return { data, counts };
  })().catch((e: unknown) => e as Error);
  if (loaded instanceof Error) return <ErrorBox message={loaded.message} />;
  const { data, counts } = loaded;
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {(data ?? []).map((s, i) => (
        <Link key={s.segment_id} href={`/segments/${s.segment_id}`} className="block">
          <Card className="h-full transition hover:border-amber-400">
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-semibold text-slate-900">{s.name}</h3>
              <div className="text-right">
                <div className="text-2xl font-semibold tabular-nums">{num(counts[i])}</div>
                <div className="text-xs text-slate-500">live count</div>
              </div>
            </div>
            <div className="mt-1 flex gap-2">
              <Badge tone={s.channel === "sms" ? "violet" : "blue"}>{s.channel.toUpperCase()}</Badge>
              {s.is_preset && <Badge tone="amber">Activation plan</Badge>}
            </div>
            {s.description && <p className="mt-2 text-sm text-slate-600">{s.description}</p>}
            <ul className="mt-2 list-disc pl-5 text-xs text-slate-500">
              {describe(s.channel as Channel, s.criteria as Criteria).slice(1).map((d) => <li key={d}>{d}</li>)}
            </ul>
            {s.activation_play && <p className="mt-2 text-xs text-slate-700"><strong>Play:</strong> {s.activation_play}</p>}
            <p className="mt-2 text-xs text-slate-400">Updated {date(s.updated_at)}</p>
          </Card>
        </Link>
      ))}
    </div>
  );
}
