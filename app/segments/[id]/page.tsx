import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { supabase } from "@/lib/supabase/server";
import { ErrorBox, Loading, PageHeader } from "@/components/ui";
import { SegmentBuilder } from "@/components/SegmentBuilder";
import { date } from "@/lib/format";
import type { Channel, Criteria } from "@/lib/segments";

export default function SegmentPage(props: PageProps<"/segments/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <SegmentLoader params={props.params} />
    </Suspense>
  );
}

async function SegmentLoader({ params }: { params: PageProps<"/segments/[id]">["params"] }) {
  const { id } = await params;
  const segmentId = Number(id);
  if (!Number.isInteger(segmentId)) notFound();
  const { data: s, error } = await (async () => supabase().from("segment").select("*").eq("segment_id", segmentId).maybeSingle())().catch(
    (e: Error) => ({ data: null, error: { message: e.message } }),
  );
  if (error) return <ErrorBox message={error.message} />;
  if (!s) notFound();
  {
    return (
      <>
        <PageHeader
          title={s.name}
          subtitle={`Reopened from its saved definition (last saved ${date(s.updated_at)}). The rule was re-run just now, so the count may differ from last time: that is the point.`}
        >
          <Link href="/segments" className="text-sm text-slate-600 underline">← All segments</Link>
        </PageHeader>
        <SegmentBuilder
          key={s.segment_id}
          id={s.segment_id}
          isPreset={s.is_preset}
          initialName={s.name}
          initialDescription={s.description ?? ""}
          initialPlay={s.activation_play ?? ""}
          initialChannel={s.channel as Channel}
          initialCriteria={s.criteria as Criteria}
        />
      </>
    );
  }
}
