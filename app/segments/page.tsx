import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { loadCampaigns, loadInteractions, loadPersons, loadReferenceDate, loadSegments, type Campaign, type CampaignMessage } from "@/lib/data";
import { CRITERIA_FIELDS, describe, evaluate, type Criteria } from "@/lib/segments";
import { leadConversion } from "@/lib/leads";
import { buildPolicy, CAP_DAYS, HOLD_LABEL, PRIORITY, type Hold } from "@/lib/contact-policy";
import { awaitingMessage, evaluateTrigger, triggerSummary, TRIGGER, type TriggerRow } from "@/lib/trigger";
import type { Person } from "@/lib/types";
import { Badge, Button, Card, ErrorBox, Flash, LifecycleBadge, Loading, PageHeader, Table, Td } from "@/components/ui";
import { CONSENT_CHANNEL_LABEL, date, dateTime, LIFECYCLE_LABEL, LIFECYCLE_ORDER, pct, TYPE_LABEL } from "@/lib/format";
import { deleteSegment, saveSegment } from "../actions";

export default function SegmentsPage(props: PageProps<"/segments">) {
  return (
    <>
      <PageHeader
        title="Segments & Activation"
        subtitle="Find the right customers automatically, send them the right message from here, and measure whether it worked."
      />
      <HowItWorks />
      <Suspense fallback={<Loading />}>
        <SegmentsData searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

function HowItWorks() {
  const steps = [
    ["1", "The CRM finds the people", "Each segment is a rule (for example \"groomed more than 3 times and also came to daycare\"). Nobody is added by hand: the lists update by themselves every time a booking, consent or merge changes."],
    ["2", "Only people you may contact", "A person appears in an audience only if they said yes to marketing, are not unsubscribed and we have a valid email or phone for their channel. The others still show, in red, with the reason."],
    ["3", "You send the message from here", "Press \"Write & send\": the CRM proposes a text that matches the segment's goal, personalises it with each customer's and dog's name, and records who got it. You can also open it in Outlook or WhatsApp."],
    ["4", "The journey measures itself", "The trigger below picks first-time daycare customers on day 21. 80 % get the message, 20 % get nothing (control). Comparing how many of each group book again tells you if the message works."],
  ];
  return (
    <Card title="How this page works" className="mb-6">
      <ol className="grid gap-3 md:grid-cols-4">
        {steps.map(([n, t, d]) => (
          <li key={n} className="rounded bg-slate-50 p-3">
            <div className="flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-amber-600 text-xs font-bold text-white">{n}</span><strong className="text-sm">{t}</strong></div>
            <p className="mt-2 text-xs leading-5 text-slate-600">{d}</p>
          </li>
        ))}
      </ol>
      <dl className="mt-4 grid gap-2 text-xs text-slate-600 md:grid-cols-4">
        <div><dt className="inline font-semibold text-slate-800">Match the rule:</dt> <dd className="inline">everyone whose history fits, whether or not we may contact them.</dd></div>
        <div><dt className="inline font-semibold text-emerald-700">Can get it now:</dt> <dd className="inline">the real audience today. Only these people receive the message or appear in exports.</dd></div>
        <div><dt className="inline font-semibold text-amber-700">Waiting (contact rules):</dt> <dd className="inline">could be contacted, but the rules below hold them back for now. The reason and the date are shown.</dd></div>
        <div><dt className="inline font-semibold text-rose-700">Cannot be contacted:</dt> <dd className="inline">fit the rule but have no consent, unsubscribed, or no address for their channel. They keep their history.</dd></div>
      </dl>
      <div id="contact-rules" className="mt-4 rounded border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
        <p className="font-semibold">Contact rules: one well-timed message, never two that overlap</p>
        <ol className="mt-1 list-decimal pl-4">
          <li><strong>1 message every {CAP_DAYS} days</strong> per person, counting every segment and the journey together. The next possible date is shown.</li>
          <li><strong>Never the same message twice:</strong> whoever already got a segment&apos;s message does not get it again; the journey message goes once per person.</li>
          <li><strong>The journey goes first:</strong> people waiting for day 21 or inside its 30-day window (with message or control) get no segment message meanwhile, so the timing is right and the control group stays clean.</li>
          <li><strong>Priority when someone fits several:</strong> {PRIORITY.map((p) => (p === "journey" ? "Journey (day 21)" : p)).join(" > ")} &gt; custom segments. The most time-sensitive message wins.</li>
        </ol>
      </div>
    </Card>
  );
}

async function SegmentsData({ searchParams }: { searchParams: PageProps<"/segments">["searchParams"] }) {
  await connection();
  const { msg } = await searchParams;
  const loaded = await Promise.all([loadPersons(), loadSegments(), loadInteractions(), loadReferenceDate(), loadCampaigns()]).catch((e: unknown) => e as Error);
  if (loaded instanceof Error) return <ErrorBox message={loaded.message} />;
  const [persons, segments, interactions, ref, { campaigns, messages }] = loaded;
  const trigger = evaluateTrigger(persons, interactions, ref);
  const policy = buildPolicy({ persons, segments, triggerRows: trigger, campaigns, messages });
  const lastSent = (segmentId: number) => campaigns.find((c) => c.kind === "segment" && Number(c.segment_id) === segmentId);

  return (
    <>
      <Flash msg={msg} />
      <div className="space-y-6">
        {segments.map((s) => {
          const r = evaluate(persons, s.criteria as Criteria);
          const { ready, held } = policy.split(r.reachable, { kind: "segment", segmentId: Number(s.segment_id), name: s.name });
          const last = lastSent(s.segment_id);
          return (
            <Card
              key={s.segment_id}
              title={<span id={`seg-${s.segment_id}`}>{s.name}{!s.is_preset && " · custom"}</span>}
              actions={
                <div className="flex flex-wrap gap-2">
                  {ready.length > 0 && (
                    <Link href={`/segments/send?segment=${s.segment_id}`} className="rounded-md bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-700">
                      ✉️ Write &amp; send to {ready.length}
                    </Link>
                  )}
                  <a href={`/api/segments/${s.segment_id}/export`} className="rounded-md bg-white px-3 py-1.5 text-sm font-medium text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50">
                    Download list (CSV)
                  </a>
                  {!s.is_preset && (
                    <form action={deleteSegment}>
                      <input type="hidden" name="segment_id" value={s.segment_id} />
                      <Button tone="danger">Delete</Button>
                    </form>
                  )}
                </div>
              }
            >
              <div className="grid gap-4 lg:grid-cols-4">
                <div className="space-y-1 text-sm lg:col-span-3">
                  <p><span className="font-semibold text-slate-800">Who:</span> {s.description}</p>
                  {s.action && <p><span className="font-semibold text-slate-800">What to do:</span> {s.action}</p>}
                  <p className="font-mono text-xs text-slate-500">Rule: {describe(s.criteria as Criteria).join("  AND  ")}</p>
                  {(s.criteria as Criteria).leadRecencyDaysLte != null && (() => {
                    const lc = leadConversion(persons, interactions, ref);
                    return (
                      <p className="rounded bg-sky-50 p-2 text-xs text-sky-900">
                        <strong>How we measure success:</strong> share of new leads who complete a first visit within 30 days of writing to us.{" "}
                        {lc.rate == null ? "Not measurable yet." : `So far ${lc.converted} of ${lc.measured} (${pct(lc.converted, lc.measured)}).`}{" "}
                        {lc.measuring > 0 && `${lc.measuring} recent ${lc.measuring === 1 ? "lead is" : "leads are"} still inside the 30 days.`}
                      </p>
                    );
                  })()}
                  {last && <p className="text-xs text-slate-500">Last campaign: <Link href={`/segments/campaigns/${last.campaign_id}`} className="link">{dateTime(last.created_at)}</Link></p>}
                </div>
                <dl className="grid grid-cols-4 gap-2 text-center">
                  <Count n={r.gross.length} label="Match the rule" tone="bg-slate-50" />
                  <Count n={ready.length} label="Can get it now" tone="bg-emerald-50" />
                  <Count n={held.length} label="Waiting (rules)" tone="bg-amber-50" />
                  <Count n={r.excluded.length} label="Cannot be contacted" tone="bg-rose-50" />
                </dl>
              </div>
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <PeopleTable title="Can get it now" people={ready} />
                <div className="space-y-4">
                  {held.length > 0 && <HeldList held={held} />}
                  <div>
                  <h3 className="mb-1 text-xs font-semibold uppercase text-slate-500">Match the rule but cannot be contacted</h3>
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
              </div>
            </Card>
          );
        })}
      </div>

      <TriggerCard rows={trigger} refDate={ref} campaigns={campaigns} messages={messages} holdFor={(id) => policy.hold(id, { kind: "journey" })} />
      <CampaignHistory campaigns={campaigns} messages={messages} />
      <Builder />
    </>
  );
}

function HeldList({ held }: { held: { person: Person; hold: Hold }[] }) {
  return (
    <div>
      <h3 className="mb-1 text-xs font-semibold uppercase text-slate-500">Waiting because of the <a href="#contact-rules" className="link">contact rules</a></h3>
      <ul className="space-y-1 text-sm">
        {held.map(({ person, hold }) => (
          <li key={person.person_id}>
            <Link href={`/contacts/${person.person_id}`} className="link font-mono">{person.person_id}</Link> {person.full_name}:{" "}
            <Badge tone="amber">{HOLD_LABEL[hold.code]}</Badge> <span className="text-amber-800">{hold.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const Count = ({ n, label, tone }: { n: number; label: string; tone: string }) => (
  <div className={`rounded p-2 ${tone}`}><dd className="text-xl font-semibold">{n}</dd><dt className="text-[11px] leading-4 text-slate-500">{label}</dt></div>
);

function PeopleTable({ title, people }: { title: string; people: Person[] }) {
  return (
    <div>
      <h3 className="mb-1 text-xs font-semibold uppercase text-slate-500">{title}</h3>
      {people.length ? (
        <Table head={["person_id", "Name", "Stage", "Grooming visits", "Daycare days", "Last visit", "Channel"]} dense>
          {people.map((p) => (
            <tr key={p.person_id}>
              <Td><Link href={`/contacts/${p.person_id}`} className="link font-mono">{p.person_id}</Link></Td>
              <Td>{p.full_name}</Td>
              <Td><LifecycleBadge stage={p.lifecycle_stage} /></Td>
              <Td className="tabular-nums">{p.grooming_count}</Td>
              <Td className="tabular-nums">{p.daycare_count}</Td>
              <Td className="tabular-nums">{p.recency_days == null ? "never" : `${p.recency_days} days ago`}</Td>
              <Td>{CONSENT_CHANNEL_LABEL[p.consent_channel]}</Td>
            </tr>
          ))}
        </Table>
      ) : <p className="text-sm text-slate-500">Nobody right now.</p>}
    </div>
  );
}

function TriggerCard({ rows, refDate, campaigns, messages, holdFor }: { rows: TriggerRow[]; refDate: string; campaigns: Campaign[]; messages: CampaignMessage[]; holdFor: (personId: string) => Hold | null }) {
  const s = triggerSummary(rows);
  const journeyIds = new Set(campaigns.filter((c) => c.kind === "journey").map((c) => c.campaign_id));
  const jm = new Map(messages.filter((m) => journeyIds.has(m.campaign_id)).map((m) => [m.person_id, m]));
  const pendingActivated = awaitingMessage(rows, new Set(jm.keys())).activated.filter((r) => !holdFor(r.person.person_id)).length;
  const rate = (x: { rate: number | null; converted: number; measured: number }) => (x.rate == null ? "not measurable yet" : `${x.converted} of ${x.measured} booked again (${pct(x.converted, x.measured)})`);

  return (
    <Card
      title={<span id="trigger">Journey trigger (automatic)</span>}
      className="mt-6"
      actions={
        pendingActivated > 0 ? (
          <Link href="/segments/send?journey=1" className="rounded-md bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-700">
            ✉️ Send to {pendingActivated} activated {pendingActivated === 1 ? "person" : "people"}
          </Link>
        ) : (
          <span className="text-xs text-slate-500">Nobody waiting for the message</span>
        )
      }
    >
      <h3 className="text-lg font-semibold text-slate-900">{TRIGGER.name}</h3>
      <p className="mt-1 text-sm text-slate-600">
        <strong>Goal:</strong> turn a first-time daycare customer into a regular one. Many people try us once and forget to book again; a friendly message three weeks
        later reminds them. Nobody has to build the list: the CRM checks every customer each time this page opens.
      </p>
      <p className="mt-1 text-sm text-slate-600">
        <strong>What to do:</strong> on day {TRIGGER.waitDays}, send the journey&apos;s own message, <em>&quot;How did {"{dog_name}"} enjoy daycare?&quot;</em>, with an
        offer for the <strong>second daycare day</strong> (half price if booked within {TRIGGER.windowDays} days). This is not the Champions message: each segment and
        the journey have their own action and their own text.
      </p>
      <div className="mt-3 grid gap-3 text-sm md:grid-cols-2 lg:grid-cols-5">
        <Spec title="1 · What starts it">A customer&apos;s <strong>first</strong> daycare day is marked <em>completed</em>.</Spec>
        <Spec title="2 · Who gets in">On <strong>day {TRIGGER.waitDays}</strong> after that day, if they can be contacted, have exactly one daycare day, and have not booked anything else.</Spec>
        <Spec title="3 · Who is left out">People we may not contact, merged duplicates, and anyone who already booked again (they do not need a reminder).</Spec>
        <Spec title="4 · Activated vs control">Of those who get in, <strong>80 % receive the message</strong> and <strong>20 % receive nothing</strong> (control). The split is fixed by the person_id number, so nobody changes group.</Spec>
        <Spec title="5 · How we know it works">We count who books a second time in the <strong>{TRIGGER.windowDays} days</strong> after day 21. If the activated group books more than the control group, the message works.</Spec>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-4">
        <Box label="Got in (day 21 reached)" value={s.entered} tone="bg-emerald-50" />
        <Box label="Waiting for day 21" value={s.waiting} tone="bg-slate-50" />
        <Box label="Left out" value={s.excluded} tone="bg-rose-50" />
        <div className="rounded bg-amber-50 p-3 text-sm">
          <div className="text-xs font-semibold uppercase text-slate-500">Result so far</div>
          <div>With message ({s.activated.entered}): <strong>{rate(s.activated)}</strong></div>
          <div>Control, no message ({s.control.entered}): <strong>{rate(s.control)}</strong></div>
        </div>
      </div>

      <details className="mt-4 rounded border border-slate-200 p-3 text-xs text-slate-600" open>
        <summary className="cursor-pointer font-semibold text-slate-700">How to read the table</summary>
        <ul className="mt-2 grid gap-1 md:grid-cols-2">
          <li><strong>First daycare day:</strong> the visit that started the journey.</li>
          <li><strong>Day 21:</strong> the date the customer enters (or entered) the journey.</li>
          <li><strong>State:</strong> <Badge tone="blue">waiting</Badge> not yet day 21 · <Badge tone="green">entered</Badge> got in · <Badge tone="red">excluded</Badge> left out (see Why).</li>
          <li><strong>Group:</strong> <Badge tone="amber">activated</Badge> gets the message · <Badge>control</Badge> gets nothing, on purpose.</li>
          <li><strong>Message:</strong> when the CRM sent it, &quot;held out&quot; for the control group, &quot;to send&quot; if it is waiting for you, or &quot;before CRM sending&quot; for older invented history.</li>
          <li><strong>Second booking:</strong> the next booking they made after day 21, if any.</li>
          <li><strong>Result:</strong> <Badge tone="green">booked again</Badge> within {TRIGGER.windowDays} days · <Badge>did not book</Badge> the {TRIGGER.windowDays} days ended without one · &quot;still measuring&quot; while the window is open.</li>
        </ul>
      </details>

      <Table head={["person_id", "Name", "First daycare day", "Day 21", "State", "Group", "Message", "Second booking", "Result", "Why"]} dense>
        {rows.map((r) => {
          const m = jm.get(r.person.person_id);
          return (
            <tr key={r.person.person_id}>
              <Td><Link href={`/contacts/${r.person.person_id}`} className="link font-mono">{r.person.person_id}</Link></Td>
              <Td>{r.person.full_name}</Td>
              <Td className="whitespace-nowrap">{date(r.visitDate)}</Td>
              <Td className="whitespace-nowrap">{date(r.entryDate)}</Td>
              <Td><Badge tone={r.state === "entered" ? "green" : r.state === "waiting" ? "blue" : "red"}>{r.state}{r.state === "waiting" ? ` (day ${r.daysSinceVisit})` : ""}</Badge></Td>
              <Td>{r.group ? <Badge tone={r.group === "control" ? "slate" : "amber"}>{r.group}</Badge> : "—"}</Td>
              <Td className="whitespace-nowrap text-xs">
                {m ? (m.status === "held_out" ? "held out" : <Link href={`/segments/campaigns/${m.campaign_id}`} className="link">sent {date(m.sent_at)}</Link>) : r.state === "entered" ? (r.converted === null ? (r.group === "activated" && holdFor(r.person.person_id) ? <span className="text-amber-700" title={holdFor(r.person.person_id)!.text}>waiting: {holdFor(r.person.person_id)!.text}</span> : <span className="text-amber-700">to send</span>) : <span className="text-slate-400">before CRM sending</span>) : "—"}
              </Td>
              <Td className="whitespace-nowrap text-xs">{r.secondBooking ? `${TYPE_LABEL[r.secondBooking.type]} booked ${date(r.secondBooking.booked_at)}` : "—"}</Td>
              <Td>{r.converted === true ? <Badge tone="green">booked again</Badge> : r.converted === false ? <Badge>did not book</Badge> : r.state === "entered" ? <span className="text-xs text-slate-500">still measuring until {date(r.windowEnd)}</span> : "—"}</Td>
              <Td className="text-xs text-rose-700">{r.reasons.join("; ")}</Td>
            </tr>
          );
        })}
      </Table>
      <p className="mt-2 text-xs text-slate-500">
        Shows first daycare days in the {TRIGGER.lookbackDays} days before the reference date ({date(refDate)}). To see the trigger fire, open a customer, add a daycare
        day and press Complete. With a handful of invented customers the percentages only show how it works; a real test needs a few hundred people per group.
      </p>
    </Card>
  );
}

function CampaignHistory({ campaigns, messages }: { campaigns: Campaign[]; messages: CampaignMessage[] }) {
  return (
    <Card title={<span id="campaigns">Campaigns sent from the CRM (all segments and the journey)</span>} className="mt-6">
      <p className="mb-2 text-xs text-slate-500">
        One row per send. &quot;From&quot; tells you whether it came from a segment (Champions, Loyals…) or from the day-21 journey, so a segment message never looks like part of the journey.
      </p>
      {!campaigns.length ? (
        <p className="text-sm text-slate-500">None yet. Use &quot;Write &amp; send&quot; on a segment or on the journey.</p>
      ) : (
        <Table head={["When", "From", "Campaign", "Subject", "Contacted", "Held out", "Mode"]} dense>
          {campaigns.map((c) => {
            const m = messages.filter((x) => x.campaign_id === c.campaign_id);
            return (
              <tr key={c.campaign_id}>
                <Td className="whitespace-nowrap text-xs">{dateTime(c.created_at)}</Td>
                <Td>{c.kind === "journey" ? <Badge tone="amber">journey</Badge> : <Badge tone="blue">segment</Badge>}</Td>
                <Td><Link href={`/segments/campaigns/${c.campaign_id}`} className="link">{c.name}</Link></Td>
                <Td className="text-xs">{c.subject}</Td>
                <Td className="tabular-nums">{m.filter((x) => x.status !== "held_out").length}</Td>
                <Td className="tabular-nums">{m.filter((x) => x.status === "held_out").length}</Td>
                <Td className="text-xs">{c.delivery === "demo_log" ? "demo (recorded)" : "test inbox"}</Td>
              </tr>
            );
          })}
        </Table>
      )}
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
    <Card title={<span id="builder">Create your own segment</span>} className="mt-6">
      <p className="mb-3 text-sm text-slate-600">Fill only the conditions you need; empty fields are ignored. &quot;Can be contacted&quot; is always added, so you can never target someone without consent.</p>
      <form action={saveSegment} className="grid gap-3 md:grid-cols-4">
        <label className="md:col-span-2"><span className="label">Name</span><input name="name" required className="input w-full" placeholder="Big spenders in Retiro" /></label>
        <label className="md:col-span-2"><span className="label">What to do with them</span><input name="action" className="input w-full" placeholder="Invite them to the summer daycare camp" /></label>
        <label className="md:col-span-4"><span className="label">Who they are (one sentence)</span><input name="description" className="input w-full" /></label>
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
        <div className="md:col-span-4"><Button>Save segment</Button></div>
      </form>
    </Card>
  );
}
