import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { loadCampaigns, loadInteractions, loadPersons, loadReferenceDate, loadSegments, type Campaign, type CampaignMessage } from "@/lib/data";
import { CRITERIA_FIELDS, describe, evaluate, type Criteria } from "@/lib/segments";
import { leadConversion } from "@/lib/leads";
import { buildPolicy, CAP_DAYS, HOLD_LABEL, PRIORITY, reactivationStops, STOP_DAYS, type Hold } from "@/lib/contact-policy";
import { awaitingMessage, evaluateTrigger, lineName, LINES, triggerSummary, TRIGGER, type Line, type TriggerRow } from "@/lib/trigger";
import { stageOf, STAGES, type Stage } from "@/lib/lifecycle";
import type { Person } from "@/lib/types";
import { Badge, Button, Card, ErrorBox, Flash, LifecycleBadge, Loading, PageHeader, Table, Td } from "@/components/ui";
import { CONSENT_CHANNEL_LABEL, date, dateTime, pct, TYPE_ICON, TYPE_LABEL } from "@/lib/format";
import { applyReactivationStop, deleteSegment, saveSegment } from "../actions";

export default function SegmentsPage(props: PageProps<"/segments">) {
  return (
    <>
      <PageHeader
        title="Segments & Activation"
        subtitle="Find the right customers automatically, send them the right message from here, and measure whether it worked."
      />
      <Suspense fallback={<Loading />}>
        <SegmentsData searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

function HowItWorks() {
  const steps = [
    ["1", "The CRM finds the people", "Each stage is a rule over the visit history (for example \"repeats grooming but never came to daycare\"). Nobody is added by hand: the lists update by themselves every time a booking, consent or merge changes."],
    ["2", "Only people you may contact", "A person appears in an audience only if they said yes to marketing, are not unsubscribed and we have a valid email or phone for their channel. The others still show, in red, with the reason."],
    ["3", "You send the message from here", "Press \"Write & send\": the CRM proposes a text that matches the segment's goal, personalises it with each customer's and dog's name, and records who got it. You can also open it in Outlook or WhatsApp."],
    ["4", "New Customers are automatic", "After a first visit the CRM waits the right time (daycare: day 21, grooming: day 42) and proposes the welcome-back message. 80 % get it, 20 % get nothing (control), so you can see if it works."],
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
          <li><strong>The journey goes first:</strong> people waiting for their journey day (21 or 42) or inside its 30-day window (with message or control) get no segment message meanwhile, so the timing is right and the control group stays clean.</li>
          <li><strong>Priority when someone fits several:</strong> {PRIORITY.map((p) => (p === "journey" ? "New Customers journey" : p)).join(" > ")} &gt; custom segments. The most time-sensitive message wins.</li>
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
  const stops = reactivationStops({ persons, campaigns, messages, segments });
  const lastSent = (segmentId: number) => campaigns.find((c) => c.kind === "segment" && Number(c.segment_id) === segmentId);

  const renderSegment = (s: (typeof segments)[number]) => {
      const r = evaluate(persons, s.criteria as Criteria);
      const { ready, held } = policy.split(r.reachable, { kind: "segment", segmentId: Number(s.segment_id), name: s.name });
      const last = lastSent(s.segment_id);
      return (
        <Card
          key={s.segment_id}
          title={<span id={(s.criteria as Criteria).stage && s.is_preset ? `stage-${(s.criteria as Criteria).stage}` : `seg-${s.segment_id}`}>{s.name}{!s.is_preset && " · custom"}</span>}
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
              {(s.criteria as Criteria).stage === "at_risk" && s.is_preset && (
                <div className="rounded bg-rose-50 p-2 text-xs text-rose-900">
                  <p>
                    <strong>Defined stop:</strong> one reactivation message only, never a discount. Whoever does not come back within {STOP_DAYS} days of it gets
                    nothing else from the CRM, and goes on the suppression list.
                  </p>
                  {stops.length === 0 ? (
                    <p className="mt-1">Nobody has received the reactivation message yet.</p>
                  ) : (
                    <ul className="mt-1 list-disc pl-4">
                      {stops.map((x) => (
                        <li key={x.person.person_id + x.sentAt}>
                          {x.person.person_id} {x.person.full_name}: sent {x.sentAt.slice(0, 10)} ·{" "}
                          {x.status === "came_back" ? "came back ✓" : x.status === "waiting" ? `waiting until ${x.stopDate}` : x.person.suppressed_flag ? "suppressed" : "reached the stop"}
                        </li>
                      ))}
                    </ul>
                  )}
                  {stops.some((x) => x.status === "stopped" && !x.person.suppressed_flag) && (
                    <form action={applyReactivationStop} className="mt-2"><Button tone="danger">Add the ones who reached the stop to the suppression list</Button></form>
                  )}
                </div>
              )}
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
  };

  // the page follows the lifecycle, left to right: New Leads, New Customers (journey), Loyals, Champions, At Risk, then custom segments
  const stageOfSeg = (x: (typeof segments)[number]) => (x.criteria as Criteria).stage;
  const presetFor = (st: Stage) => segments.filter((x) => x.is_preset && stageOfSeg(x) === st);
  const others = segments.filter((x) => !(x.is_preset && stageOfSeg(x)));
  const counts = Object.fromEntries(STAGES.map((st) => [st.key, 0])) as Record<Stage, number>;
  for (const p of persons) if (!p.merged_into_person_id) counts[stageOf(p)]++;

  return (
    <>
      <Flash msg={msg} />
      <LifecycleStrip counts={counts} />
      <div className="space-y-6">
        <TriggerCard rows={trigger} refDate={ref} campaigns={campaigns} messages={messages} holdFor={(id) => policy.hold(id, { kind: "journey" })} count={counts.new_customer} />
        <HowItWorks />
        {presetFor("new_lead").map(renderSegment)}
        {presetFor("loyal").map(renderSegment)}
        {presetFor("champion").map(renderSegment)}
        {presetFor("at_risk").map(renderSegment)}
        {others.map(renderSegment)}
      </div>

      <CampaignHistory campaigns={campaigns} messages={messages} />
      <Builder />
    </>
  );
}

const STRIP_TONE: Record<Stage, string> = {
  new_lead: "border-sky-200 bg-sky-50",
  new_customer: "border-amber-200 bg-amber-50",
  loyal: "border-emerald-200 bg-emerald-50",
  champion: "border-violet-200 bg-violet-50",
  at_risk: "border-rose-200 bg-rose-50",
};
const STRIP_ANCHOR: Record<Stage, string> = { new_lead: "#stage-new_lead", new_customer: "#new-customers", loyal: "#stage-loyal", champion: "#stage-champion", at_risk: "#stage-at_risk" };

/** The whole lifecycle at a glance: every customer is in exactly one box. */
function LifecycleStrip({ counts }: { counts: Record<Stage, number> }) {
  const flow = STAGES.filter((s) => s.key !== "at_risk");
  const risk = STAGES.find((s) => s.key === "at_risk")!;
  const box = (s: (typeof STAGES)[number]) => (
    <a key={s.key} href={STRIP_ANCHOR[s.key]} className={`block rounded-lg border p-3 hover:shadow ${STRIP_TONE[s.key]}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-slate-900">{s.name}</span>
        <span className="text-2xl font-semibold tabular-nums text-slate-900">{counts[s.key]}</span>
      </div>
      <div className="text-xs font-medium text-slate-500">{s.short}</div>
      <p className="mt-2 text-xs leading-5 text-slate-700"><strong>Who:</strong> {s.who}</p>
      <p className="mt-1 text-xs leading-5 text-slate-700"><strong>Gets:</strong> {s.gets}</p>
    </a>
  );
  return (
    <Card title="The customer lifecycle: every customer is in exactly ONE stage" className="mb-6">
      <div className="grid items-stretch gap-2 lg:grid-cols-[1fr_auto_1fr_auto_1fr_auto_1fr_auto_1fr]">
        {flow.map((s) => [box(s), <div key={`${s.key}-arrow`} className="hidden items-center text-xl text-slate-400 lg:flex">→</div>])}
        {box(risk)}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Customers move to the right as they come back: first a lead, then a first visit, then a repeat in one line, then both lines. Anyone who has not come for more than 9
        months moves to <strong>At Risk</strong>, whatever stage they were in. Click a box to jump to it. Each stage has its own message, and the contact rules make sure
        nobody gets two messages at once.
      </p>
    </Card>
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
              <Td><LifecycleBadge stage={stageOf(p)} /></Td>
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

function TriggerCard({ rows, refDate, campaigns, messages, holdFor, count }: { rows: TriggerRow[]; refDate: string; campaigns: Campaign[]; messages: CampaignMessage[]; holdFor: (personId: string) => Hold | null; count: number }) {
  const journeyIds = new Set(campaigns.filter((c) => c.kind === "journey").map((c) => c.campaign_id));
  const jm = new Map(messages.filter((m) => journeyIds.has(m.campaign_id)).map((m) => [m.person_id, m]));
  const rate = (x: { rate: number | null; converted: number; measured: number }) => (x.rate == null ? "not measurable yet" : `${x.converted} of ${x.measured} booked again (${pct(x.converted, x.measured)})`);
  const pending = (l: Line) => awaitingMessage(rows, new Set(jm.keys()), l).activated.filter((r) => !holdFor(r.person.person_id)).length;

  return (
    <Card
      title={<span id="new-customers">⚡ Journey trigger (automatic) · New Customers</span>}
      actions={
        <div className="flex flex-wrap gap-2">
          {LINES.map((l) =>
            pending(l) > 0 ? (
              <Link key={l} href={`/segments/send?journey=${l}`} className="rounded-md bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-700">
                ✉️ {lineName(l)} day {TRIGGER.waitDays[l]}: send to {pending(l)}
              </Link>
            ) : (
              <span key={l} className="rounded-md bg-slate-50 px-3 py-1.5 text-xs text-slate-500">{lineName(l)} day {TRIGGER.waitDays[l]}: nobody due today</span>
            ),
          )}
        </div>
      }
    >
      <div className="grid gap-4 lg:grid-cols-4">
        <div className="space-y-1 text-sm lg:col-span-3">
          <p><span className="font-semibold text-slate-800">Who:</span> came once and have not repeated yet ({count} people in this stage right now).</p>
          <p>
            <span className="font-semibold text-slate-800">What to do:</span> nothing by hand. The CRM waits the right number of days after the <strong>first visit</strong> and
            then proposes the message, timed to how often each need comes back:
          </p>
          <ul className="ml-4 list-disc text-slate-700">
            <li><strong>Daycare first → day {TRIGGER.waitDays.daycare}.</strong> Daycare is a weekly or fortnightly habit, so three weeks is when a first-timer has clearly not come back. Message: &quot;How did {"{dog_name}"} enjoy daycare?&quot; and an invitation to book the second day. No discount.</li>
            <li><strong>Grooming first → day {TRIGGER.waitDays.grooming}.</strong> A coat needs the next groom after about six weeks, so writing earlier would be too soon. Message: &quot;Time for {"{dog_name}"}&apos;s next groom?&quot;, same groomer and notes. No discount.</li>
          </ul>
          <p className="text-xs text-slate-500">
            Who is left out: people we may not contact, merged duplicates, and anyone who already booked again. Of those who get in, <strong>80 % get the message</strong> and
            <strong> 20 % get nothing</strong> (control group, fixed by the person_id number). If the 80 % book again more often than the 20 %, the message works.
          </p>
        </div>
        <div className="space-y-2">
          {LINES.map((l) => {
            const s = triggerSummary(rows, l);
            return (
              <div key={l} className="rounded bg-amber-50 p-2 text-xs">
                <div className="font-semibold uppercase text-slate-500">{lineName(l)} (day {TRIGGER.waitDays[l]})</div>
                <div>In: {s.entered} · waiting: {s.waiting} · left out: {s.excluded}</div>
                <div>With message ({s.activated.entered}): <strong>{rate(s.activated)}</strong></div>
                <div>Control ({s.control.entered}): <strong>{rate(s.control)}</strong></div>
              </div>
            );
          })}
        </div>
      </div>

      <details className="mt-4 rounded border border-slate-200 p-3 text-xs text-slate-600">
        <summary className="cursor-pointer font-semibold text-slate-700">How to read the table</summary>
        <ul className="mt-2 grid gap-1 md:grid-cols-2">
          <li><strong>Line / First visit:</strong> the person&apos;s first visit ever, which starts the journey and sets the day.</li>
          <li><strong>Message day:</strong> first visit + {TRIGGER.waitDays.daycare} days (daycare) or + {TRIGGER.waitDays.grooming} days (grooming).</li>
          <li><strong>State:</strong> <Badge tone="blue">waiting</Badge> the day has not come · <Badge tone="green">entered</Badge> got in · <Badge tone="red">excluded</Badge> left out (see Why).</li>
          <li><strong>Group:</strong> <Badge tone="amber">activated</Badge> gets the message · <Badge>control</Badge> gets nothing, on purpose.</li>
          <li><strong>Message:</strong> when the CRM sent it, &quot;held out&quot; for the control group, &quot;to send&quot; if it is waiting for you, or &quot;before CRM sending&quot; for older invented history.</li>
          <li><strong>Result:</strong> <Badge tone="green">booked again</Badge> within {TRIGGER.windowDays} days · <Badge>did not book</Badge> · &quot;still measuring&quot; while the window is open.</li>
        </ul>
      </details>

      <Table head={["person_id", "Name", "Line", "First visit", "Message day", "State", "Group", "Message", "Second booking", "Result", "Why"]} dense>
        {rows.map((r) => {
          const m = jm.get(r.person.person_id);
          const h = r.group === "activated" ? holdFor(r.person.person_id) : null;
          return (
            <tr key={r.person.person_id}>
              <Td><Link href={`/contacts/${r.person.person_id}`} className="link font-mono">{r.person.person_id}</Link></Td>
              <Td>{r.person.full_name}</Td>
              <Td>{TYPE_ICON[r.line]} {lineName(r.line)}</Td>
              <Td className="whitespace-nowrap">{date(r.visitDate)}</Td>
              <Td className="whitespace-nowrap">{date(r.entryDate)} <span className="text-slate-400">(day {TRIGGER.waitDays[r.line]})</span></Td>
              <Td><Badge tone={r.state === "entered" ? "green" : r.state === "waiting" ? "blue" : "red"}>{r.state}{r.state === "waiting" ? ` (day ${r.daysSinceVisit})` : ""}</Badge></Td>
              <Td>{r.group ? <Badge tone={r.group === "control" ? "slate" : "amber"}>{r.group}</Badge> : "—"}</Td>
              <Td className="whitespace-nowrap text-xs">
                {m ? (m.status === "held_out" ? "held out" : <Link href={`/segments/campaigns/${m.campaign_id}`} className="link">sent {date(m.sent_at)}</Link>) : r.state === "entered" ? (r.converted === null ? (h ? <span className="text-amber-700" title={h.text}>waiting: {h.text}</span> : r.group === "activated" ? <span className="text-amber-700">to send</span> : "held out when sending") : <span className="text-slate-400">before CRM sending</span>) : "—"}
              </Td>
              <Td className="whitespace-nowrap text-xs">{r.secondBooking ? `${TYPE_LABEL[r.secondBooking.type]} booked ${date(r.secondBooking.booked_at)}` : "—"}</Td>
              <Td>{r.converted === true ? <Badge tone="green">booked again</Badge> : r.converted === false ? <Badge>did not book</Badge> : r.state === "entered" ? <span className="text-xs text-slate-500">still measuring until {date(r.windowEnd)}</span> : "—"}</Td>
              <Td className="text-xs text-rose-700">{r.reasons.join("; ")}</Td>
            </tr>
          );
        })}
      </Table>
      <p className="mt-2 text-xs text-slate-500">
        Shows first visits in the {TRIGGER.lookbackDays} days before the reference date ({date(refDate)}). With a handful of invented customers the percentages only show
        how it works; a real test needs a few hundred people per group.
      </p>
    </Card>
  );
}

function CampaignHistory({ campaigns, messages }: { campaigns: Campaign[]; messages: CampaignMessage[] }) {
  return (
    <Card title={<span id="campaigns">Campaigns sent from the CRM (all segments and the journey)</span>} className="mt-6">
      <p className="mb-2 text-xs text-slate-500">
        One row per send. &quot;From&quot; tells you whether it came from a segment (Champions, Loyals…) or from the New Customers journey (day 21 / day 42), so a segment message never looks like part of the journey.
      </p>
      {!campaigns.length ? (
        <p className="text-sm text-slate-500">None yet. Use &quot;Write &amp; send&quot; on a segment or on the journey.</p>
      ) : (
        <Table head={["When", "From", "Campaign", "Subject (template: each person gets their own names)", "Contacted", "Held out", "Mode"]} dense>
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
            {f.kind === "stage" && (
              <select name={f.key} className="input w-full"><option value="">any</option>{STAGES.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}</select>
            )}
            {f.kind === "boolean" && (
              <select name={f.key} className="input w-full"><option value="">any</option><option value="true">true</option><option value="false">false</option></select>
            )}
          </label>
        ))}
        <div className="md:col-span-4"><Button>Save segment</Button></div>
      </form>
    </Card>
  );
}
