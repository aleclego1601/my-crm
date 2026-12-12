import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { loadInteractions, loadPersons, loadReferenceDate, loadSegments } from "@/lib/data";
import { CRITERIA_FIELDS, describe, evaluate, type Criteria } from "@/lib/segments";
import { evaluateTrigger, triggerSummary, TRIGGER, type TriggerRow } from "@/lib/trigger";
import type { Person } from "@/lib/types";
import { Badge, Button, Card, ErrorBox, Flash, LifecycleBadge, Loading, PageHeader, PasscodeField, Table, Td } from "@/components/ui";
import { units, CONSENT_CHANNEL_LABEL, date, LIFECYCLE_LABEL, LIFECYCLE_ORDER, pct, TYPE_LABEL } from "@/lib/format";
import { deleteSegment, saveSegment } from "../actions";

export default function SegmentsPage(props: PageProps<"/segments">) {
  return (
    <>
      <PageHeader
        title="Segments & Activation"
        subtitle="Segments are stored as rules, not lists: the counts below are recomputed from the data on every visit. Only reachable persons are ever activated."
      />
      <Suspense fallback={<Loading />}>
        <SegmentsData searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function SegmentsData({ searchParams }: { searchParams: PageProps<"/segments">["searchParams"] }) {
  await connection();
  const { msg } = await searchParams;
  const loaded = await Promise.all([loadPersons(), loadSegments(), loadInteractions(), loadReferenceDate()]).catch((e: unknown) => e as Error);
  if (loaded instanceof Error) return <ErrorBox message={loaded.message} />;
  const [persons, segments, interactions, ref] = loaded;
  const trigger = evaluateTrigger(persons, interactions, ref);

  return (
    <>
      <Flash msg={msg} />
      <div className="space-y-6">
        {segments.map((s) => {
          const r = evaluate(persons, s.criteria as Criteria);
          return (
            <Card
              key={s.segment_id}
              title={<span id={`seg-${s.segment_id}`}>{s.name}{!s.is_preset && " · custom"}</span>}
              actions={
                <div className="flex gap-2">
                  <a href={`/api/segments/${s.segment_id}/export`} className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
                    Export reachable (CSV)
                  </a>
                  {!s.is_preset && (
                    <form action={deleteSegment} className="flex gap-1">
                      <input type="hidden" name="segment_id" value={s.segment_id} />
                      <PasscodeField />
                      <Button tone="danger">Delete</Button>
                    </form>
                  )}
                </div>
              }
            >
              <div className="grid gap-4 lg:grid-cols-4">
                <div className="lg:col-span-3">
                  <p className="text-sm text-slate-700">{s.description}</p>
                  <p className="mt-2 font-mono text-xs text-slate-600">{describe(s.criteria as Criteria).join("  AND  ")}</p>
                  {s.action && <p className="mt-2 text-sm"><strong>Action:</strong> {s.action}</p>}
                </div>
                <dl className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded bg-slate-50 p-2"><dt className="text-xs text-slate-500">Gross</dt><dd className="text-xl font-semibold">{r.gross.length}</dd></div>
                  <div className="rounded bg-emerald-50 p-2"><dt className="text-xs text-slate-500">Reachable</dt><dd className="text-xl font-semibold">{r.reachable.length}</dd></div>
                  <div className="rounded bg-rose-50 p-2"><dt className="text-xs text-slate-500">Excluded</dt><dd className="text-xl font-semibold">{r.excluded.length}</dd></div>
                </dl>
              </div>
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <PeopleTable title="In the audience" people={r.reachable} />
                <div>
                  <h3 className="mb-1 text-xs font-semibold uppercase text-slate-500">Match the rule but excluded</h3>
                  {r.excluded.length ? (
                    <ul className="space-y-1 text-sm">
                      {r.excluded.map(({ person, reasons }) => (
                        <li key={person.person_id}>
                          <Link href={`/contacts/${person.person_id}`} className="link font-mono">{person.person_id}</Link> {person.full_name}:{" "}
                          <span className="text-rose-700">{reasons.join("; ")}</span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="text-sm text-slate-500">Nobody.</p>}
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <TriggerCard rows={trigger} refDate={ref} />
      <Builder />
    </>
  );
}

function PeopleTable({ title, people }: { title: string; people: Person[] }) {
  return (
    <div>
      <h3 className="mb-1 text-xs font-semibold uppercase text-slate-500">{title}</h3>
      {people.length ? (
        <Table head={["person_id", "Name", "Stage", "Groom.", "D/H", "Recency", "Channel"]} dense>
          {people.map((p) => (
            <tr key={p.person_id}>
              <Td><Link href={`/contacts/${p.person_id}`} className="link font-mono">{p.person_id}</Link></Td>
              <Td>{p.full_name}</Td>
              <Td><LifecycleBadge stage={p.lifecycle_stage} /></Td>
              <Td className="tabular-nums">{p.grooming_count}</Td>
              <Td className="tabular-nums">{p.daycare_hotel_count}</Td>
              <Td className="tabular-nums">{p.recency_days ?? "—"} d</Td>
              <Td>{CONSENT_CHANNEL_LABEL[p.consent_channel]}</Td>
            </tr>
          ))}
        </Table>
      ) : <p className="text-sm text-slate-500">Nobody right now.</p>}
    </div>
  );
}

function TriggerCard({ rows, refDate }: { rows: TriggerRow[]; refDate: string }) {
  const s = triggerSummary(rows);
  const rate = (x: { rate: number | null; converted: number; measured: number }) => (x.rate == null ? "not measurable yet" : `${x.converted}/${x.measured} = ${pct(x.converted, x.measured)}`);
  return (
    <Card title={<span id="trigger">Journey trigger</span>} className="mt-6">
      <h3 className="text-lg font-semibold text-slate-900">{TRIGGER.name}</h3>
      <div className="mt-3 grid gap-3 text-sm md:grid-cols-2 lg:grid-cols-5">
        <Spec title="Event">A <code>daycare</code> or <code>hotel</code> interaction becomes <code>completed</code> (the person&apos;s first stay).</Spec>
        <Spec title="Who enters">On day {TRIGGER.waitDays} after check-out: <code>is_reachable = true</code>, exactly 1 completed daycare/hotel stay, no second booking and <code>has_future_booking = false</code>.</Spec>
        <Spec title="Excluded">Not reachable (no consent, suppressed, no valid address for the channel), merged person_ids, anyone who already booked again or has a future booking.</Spec>
        <Spec title="Control group">{Math.round(TRIGGER.controlShare * 100)}% of entrants get nothing (person_id number divisible by 5: fixed, so nobody switches group). {100 - Math.round(TRIGGER.controlShare * 100)}% get the message.</Spec>
        <Spec title="Success">Second-booking rate within {TRIGGER.windowDays} days of entering, activated vs control. The difference is the effect of the message.</Spec>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-4">
        <Box label="Entered" value={s.entered} tone="bg-emerald-50" />
        <Box label="Waiting for day 21" value={s.waiting} tone="bg-slate-50" />
        <Box label="Excluded" value={s.excluded} tone="bg-rose-50" />
        <div className="rounded bg-amber-50 p-3 text-sm">
          <div>Activated ({s.activated.entered}): <strong>{rate(s.activated)}</strong></div>
          <div>Control ({s.control.entered}): <strong>{rate(s.control)}</strong></div>
        </div>
      </div>

      <Table head={["person_id", "Name", "First stay", "Ended", "Day 21", "State", "Group", "Second booking", "Result", "Why"]} dense>
        {rows.map((r) => (
          <tr key={r.person.person_id}>
            <Td><Link href={`/contacts/${r.person.person_id}`} className="link font-mono">{r.person.person_id}</Link></Td>
            <Td>{r.person.full_name}</Td>
            <Td>{TYPE_LABEL[r.stay.type]} · {units(r.stay.type, r.stay.duration_units)}</Td>
            <Td className="whitespace-nowrap">{date(r.stayEnd)}</Td>
            <Td className="whitespace-nowrap">{date(r.entryDate)}</Td>
            <Td><Badge tone={r.state === "entered" ? "green" : r.state === "waiting" ? "blue" : "red"}>{r.state}{r.state === "waiting" ? ` (day ${r.daysSinceStay})` : ""}</Badge></Td>
            <Td>{r.group ? <Badge tone={r.group === "control" ? "slate" : "amber"}>{r.group}</Badge> : "—"}</Td>
            <Td className="whitespace-nowrap text-xs">{r.secondBooking ? `${TYPE_LABEL[r.secondBooking.type]} booked ${date(r.secondBooking.booked_at)}` : "—"}</Td>
            <Td>{r.converted === true ? <Badge tone="green">converted</Badge> : r.converted === false ? <Badge>no 2nd booking</Badge> : r.state === "entered" ? <span className="text-xs text-slate-500">window open until {date(r.windowEnd)}</span> : "—"}</Td>
            <Td className="text-xs text-rose-700">{r.reasons.join("; ")}</Td>
          </tr>
        ))}
      </Table>
      <p className="mt-2 text-xs text-slate-500">
        Lists first stays that ended in the {TRIGGER.lookbackDays} days before the reference date ({date(refDate)}). Mark a scheduled daycare/hotel booking as completed in a
        person&apos;s timeline to fire the event. With a handful of synthetic people the rates only show the mechanics; a real test needs a few hundred entrants per group.
      </p>
    </Card>
  );
}

const Spec = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="rounded border border-slate-200 p-3"><div className="text-xs font-semibold uppercase text-slate-500">{title}</div><p className="mt-1 text-xs leading-5 text-slate-700">{children}</p></div>
);
const Box = ({ label, value, tone }: { label: string; value: number; tone: string }) => (
  <div className={`rounded p-3 text-center ${tone}`}><div className="text-xs text-slate-500">{label}</div><div className="text-2xl font-semibold">{value}</div></div>
);

function Builder() {
  return (
    <Card title={<span id="builder">Build a custom segment</span>} className="mt-6">
      <form action={saveSegment} className="grid gap-3 md:grid-cols-4">
        <label className="md:col-span-2"><span className="label">Name</span><input name="name" required className="input w-full" placeholder="Big spenders in Retiro" /></label>
        <label className="md:col-span-2"><span className="label">Action</span><input name="action" className="input w-full" placeholder="What the business will do with them" /></label>
        <label className="md:col-span-4"><span className="label">Description</span><input name="description" className="input w-full" /></label>
        {CRITERIA_FIELDS.map((f) => (
          <label key={f.key}>
            <span className="label font-mono">{f.label}</span>
            {f.kind === "number" && <input name={f.key} type="number" className="input w-full" />}
            {f.kind === "text" && <input name={f.key} className="input w-full" />}
            {f.kind === "boolean" && (
              <select name={f.key} className="input w-full"><option value="">any</option><option value="true">true</option><option value="false">false</option></select>
            )}
            {f.kind === "stages" && (
              <select name={f.key} multiple className="input h-20 w-full">{LIFECYCLE_ORDER.map((s) => <option key={s} value={s}>{LIFECYCLE_LABEL[s]}</option>)}</select>
            )}
          </label>
        ))}
        <div className="flex items-end gap-2 md:col-span-4">
          <span className="text-xs text-slate-500">is_reachable = true is always added. Leave a field empty to ignore it.</span>
          <PasscodeField />
          <Button>Save segment</Button>
        </div>
      </form>
    </Card>
  );
}
