import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { supabase } from "@/lib/supabase/server";
import { Badge, Card, ErrorBox, Loading, PageHeader, Stat, Table, Td } from "@/components/ui";
import { date, num, pct } from "@/lib/format";

export default function ShelterPage() {
  return (
    <>
      <PageHeader
        title="Shelter & adoptions"
        subtitle="Abandoned dogs in our care and the people who apply to adopt them. Applicants live in the same contact table as customers: an applicant is a prospect, and an adopter is a family we want to look after for the dog's whole life."
      />
      <Suspense fallback={<Loading />}>
        <Shelter />
      </Suspense>
    </>
  );
}

async function Shelter() {
  await connection();
  const loaded = await (async () => {
    const sb = supabase();
    const [dogsRes, appsRes, adoptersRes] = await Promise.all([
      sb.from("shelter_dog_view").select("*").order("shelter_dog_id"),
      sb.from("source_adoptions").select("status"),
      sb.from("contact_profile").select("contact_id,full_name,paid_count,service_persona,lifecycle_stage").eq("is_adopter", true),
    ]);
    for (const r of [dogsRes, appsRes, adoptersRes]) if (r.error) throw new Error(r.error.message);
    const dogs = dogsRes.data ?? [];
    const apps = appsRes.data ?? [];
    const adopters = adoptersRes.data ?? [];
    const byStatus = (s: string) => apps.filter((a) => String(a.status).trim().toLowerCase() === s).length;
    const adoptersCustomers = adopters.filter((a) => a.paid_count > 0).length;
    const tone = { available: "green", reserved: "amber", adopted: "violet" } as const;
    return { dogs, apps, adopters, byStatus, adoptersCustomers, tone };
  })().catch((e: unknown) => e as Error);
  if (loaded instanceof Error) return <ErrorBox message={loaded.message} />;
  const { dogs, apps, adopters, byStatus, adoptersCustomers, tone } = loaded;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="Dogs in our care" value={num(dogs.filter((d) => d.status !== "adopted").length)} hint={`${num(dogs.filter((d) => d.status === "available").length)} available`} />
        <Stat label="Dogs adopted" value={num(dogs.filter((d) => d.status === "adopted").length)} />
        <Stat label="Applications" value={num(apps.length)} hint={`${num(byStatus("submitted") + byStatus("in_review"))} open`} />
        <Stat label="Approval rate" value={pct(byStatus("adopted"), apps.length)} hint={`${num(byStatus("rejected"))} rejected · ${num(byStatus("withdrawn"))} withdrawn`} />
        <Stat label="Adopters who became customers" value={`${num(adoptersCustomers)} / ${num(adopters.length)}`} hint="used grooming, vet, boarding or shop" />
      </div>
      <Card title="Adoption funnel">
        <div className="grid grid-cols-5 gap-2 text-center text-sm">
          {["submitted", "in_review", "adopted", "rejected", "withdrawn"].map((s) => (
            <div key={s} className="rounded-md bg-slate-50 p-3">
              <div className="text-2xl font-semibold tabular-nums">{num(byStatus(s))}</div>
              <div className="capitalize text-slate-600">{s.replace("_", " ")}</div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-sm text-slate-600">
          Applicants who never bought anything are the audience of the{" "}
          <Link href="/segments" className="underline">“Adoption applicants who never bought”</Link> segment: a welcome pack for new adopters is the one place a discount is justified.
        </p>
      </Card>
      <Card title="Dogs">
        <Table head={["ID", "Name", "Breed", "Size", "Sex", "Age", "In since", "Applications", "Status", "Adopted by"]} dense>
          {dogs.map((d) => (
            <tr key={d.shelter_dog_id}>
              <Td className="font-mono text-xs">{d.shelter_dog_id}</Td>
              <Td className="font-medium">{d.name}</Td>
              <Td>{d.breed}</Td>
              <Td className="capitalize">{d.size}</Td>
              <Td className="capitalize">{d.sex}</Td>
              <Td>{d.age_years} y</Td>
              <Td className="text-xs">{date(d.intake_date)}</Td>
              <Td className="tabular-nums">{num(d.applications)}</Td>
              <Td><Badge tone={tone[d.status as keyof typeof tone] ?? "slate"}>{d.status}</Badge></Td>
              <Td>{d.adopter_contact_id ? <Link className="underline" href={`/contacts/${d.adopter_contact_id}`}>#{d.adopter_contact_id}</Link> : "—"}</Td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
