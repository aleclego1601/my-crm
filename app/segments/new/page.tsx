import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { SegmentBuilder } from "@/components/SegmentBuilder";

export default function NewSegmentPage() {
  return (
    <>
      <PageHeader title="New segment" subtitle="Combine criteria. The count updates the moment a criterion changes, before anything is exported.">
        <Link href="/segments" className="text-sm text-slate-600 underline">← All segments</Link>
      </PageHeader>
      <SegmentBuilder />
    </>
  );
}
