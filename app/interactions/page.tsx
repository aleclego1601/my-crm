import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { loadDogs, loadInteractions, loadPersons } from "@/lib/data";
import { Button, Card, ErrorBox, Flash, Loading, PageHeader, PasscodeField, StatusBadge, Table, Td } from "@/components/ui";
import { CHANNEL_LABEL, dateTime, eur, SOURCE_LABEL, STATUS_LABEL, TYPE_ICON, TYPE_LABEL } from "@/lib/format";
import { setInteractionStatus } from "../actions";

export default function InteractionsPage(props: PageProps<"/interactions">) {
  return (
    <>
      <PageHeader title="Interactions" subtitle="Every lead, grooming appointment, daycare day and hotel stay, newest first. This table is what every derived attribute is computed from." />
      <Suspense fallback={<Loading />}>
        <InteractionsData searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

async function InteractionsData({ searchParams }: { searchParams: PageProps<"/interactions">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const [type, status, channel, person] = [one(sp.type), one(sp.status), one(sp.channel), one(sp.person).trim().toUpperCase()];
  const loaded = await Promise.all([loadInteractions(), loadPersons(), loadDogs()]).catch((e: unknown) => e as Error);
  if (loaded instanceof Error) return <ErrorBox message={loaded.message} />;
  const [all, persons, dogs] = loaded;
  const name = new Map(persons.map((p) => [p.person_id, p.full_name]));
  const dogName = new Map(dogs.map((d) => [d.dog_id, d.dog_name]));
  const rows = all
    .filter((i) => (!type || i.type === type) && (!status || i.status === status) && (!channel || i.channel === channel) && (!person || i.person_id === person))
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  const completed = rows.filter((i) => i.status === "completed");
  const back = `/interactions?type=${type}&status=${status}&channel=${channel}&person=${person}`;

  const select = (n: string, v: string, labels: Record<string, string>) => (
    <label>
      <span className="label">{n}</span>
      <select name={n} defaultValue={v} className="input">
        <option value="">All</option>
        {Object.entries(labels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
    </label>
  );

  return (
    <>
      <Flash msg={sp.msg} />
      <form method="get" className="mb-4 flex flex-wrap items-end gap-3">
        {select("type", type, TYPE_LABEL)}
        {select("status", status, STATUS_LABEL)}
        {select("channel", channel, CHANNEL_LABEL)}
        <label><span className="label">person_id</span><input name="person" defaultValue={person} placeholder="P-001" className="input w-28" /></label>
        <Button>Filter</Button>
        <Link href="/interactions" className="pb-2 text-sm text-slate-500 hover:underline">Reset</Link>
      </form>
      <Card title={`${rows.length} interactions · ${completed.length} completed · ${eur(completed.reduce((s, i) => s + (i.amount_eur ?? 0), 0))} completed revenue`}>
        <Table head={["interaction_id", "person_id", "dog_id", "type", "booked_at", "occurred_at", "ended_at", "duration_units", "status", "amount_eur", "channel", "source", ""]} dense>
          {rows.map((i) => (
            <tr key={i.interaction_id}>
              <Td className="font-mono text-xs">{i.interaction_id}</Td>
              <Td><Link href={`/contacts/${i.person_id}`} className="link font-mono">{i.person_id}</Link><div className="text-xs text-slate-500">{name.get(i.person_id)}</div></Td>
              <Td className="font-mono text-xs">{i.dog_id ?? "—"}<div className="font-sans text-slate-500">{i.dog_id ? dogName.get(i.dog_id) : ""}</div></Td>
              <Td className="whitespace-nowrap">{TYPE_ICON[i.type]} {i.type}</Td>
              <Td className="whitespace-nowrap text-xs">{dateTime(i.booked_at)}</Td>
              <Td className="whitespace-nowrap text-xs">{dateTime(i.occurred_at)}</Td>
              <Td className="whitespace-nowrap text-xs">{dateTime(i.ended_at)}</Td>
              <Td className="tabular-nums">{i.duration_units ?? "—"}</Td>
              <Td><StatusBadge status={i.status} /></Td>
              <Td className="tabular-nums">{eur(i.amount_eur)}</Td>
              <Td className="text-xs">{i.channel ?? "—"}</Td>
              <Td className="text-xs">{SOURCE_LABEL[i.source_name] ?? i.source_name} <span className="font-mono">{i.source_row_id}</span></Td>
              <Td>
                {i.status === "scheduled" && (
                  <form action={setInteractionStatus} className="flex gap-1">
                    <input type="hidden" name="interaction_id" value={i.interaction_id} />
                    <input type="hidden" name="back" value={back} />
                    <PasscodeField />
                    <Button tone="secondary" name="status" value="completed">Complete</Button>
                  </form>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  );
}
