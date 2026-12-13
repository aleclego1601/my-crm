import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { loadCampaigns, loadDogs, loadInteractions, loadPersons, loadReferenceDate, loadSegments } from "@/lib/data";
import { evaluate, type Criteria } from "@/lib/segments";
import { awaitingMessage, evaluateTrigger, journeyName, lineName, TRIGGER, type Line } from "@/lib/trigger";
import { defaultTemplate, deliveryMode, toRecipients } from "@/lib/campaigns";
import { buildPolicy, CAP_DAYS, HOLD_LABEL, type Audience } from "@/lib/contact-policy";
import { Button, Card, ErrorBox, Flash, Loading, PageHeader } from "@/components/ui";
import { Composer } from "@/components/Composer";
import { sendCampaign } from "../../actions";

export default function SendPage(props: PageProps<"/segments/send">) {
  return (
    <Suspense fallback={<Loading />}>
      <SendData searchParams={props.searchParams} />
    </Suspense>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

async function SendData({ searchParams }: { searchParams: PageProps<"/segments/send">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const jp = one(sp.journey);
  const journey = !!jp;
  const line: Line = jp === "grooming" ? "grooming" : "daycare"; // "1" (old links) = daycare
  const segmentId = one(sp.segment);
  const loaded = await Promise.all([loadPersons(), loadDogs(), loadSegments(), loadInteractions(), loadReferenceDate(), loadCampaigns()]).catch((e: unknown) => e as Error);
  if (loaded instanceof Error) return <ErrorBox message={loaded.message} />;
  const [persons, dogs, segments, interactions, ref, { campaigns, messages }] = loaded;

  let title: string;
  let why: string;
  let template;
  let targets;
  let heldOut = 0;
  let audience: Audience = { kind: "journey" };
  let excluded = 0;
  if (journey) {
    const journeyIds = new Set(campaigns.filter((c) => c.kind === "journey").map((c) => c.campaign_id));
    const done = new Set(messages.filter((m) => journeyIds.has(m.campaign_id)).map((m) => m.person_id));
    const due = awaitingMessage(evaluateTrigger(persons, interactions, ref), done, line);
    targets = due.activated.map((r) => r.person);
    heldOut = due.control.length;
    title = `New Customers · ${journeyName(line)}`;
    why = `These new customers reached day ${TRIGGER.waitDays[line]} after their first ${lineName(line).toLowerCase()} visit, have not booked again, and are still inside the ${TRIGGER.windowDays}-day measuring window. Only the activated group (80 %) gets the message; the control group (20 %) is recorded but receives nothing, so you can see whether the message really brings second bookings.`;
    template = defaultTemplate(`journey:${line}`);
  } else {
    const seg = segments.find((s) => String(s.segment_id) === segmentId);
    if (!seg) return <ErrorBox message="Segment not found. Go back to Segments & Activation and pick one." />;
    const r = evaluate(persons, seg.criteria as Criteria);
    targets = r.reachable;
    excluded = r.excluded.length;
    title = `Campaign to ${seg.name}`;
    audience = { kind: "segment", segmentId: Number(seg.segment_id), name: seg.name };
    why = `${seg.description ?? ""} Recommended action: ${seg.action ?? "—"}`;
    template = defaultTemplate(seg.name);
  }
  // contact policy: 1 message / 30 days, never the same one twice, journey first, priority order
  const policy = buildPolicy({ persons, segments, triggerRows: evaluateTrigger(persons, interactions, ref), campaigns, messages });
  const { ready, held: waiting } = policy.split(targets, audience);
  const recipients = toRecipients(ready, dogs);
  const mode = deliveryMode();
  const byChannel = (c: string) => recipients.filter((r) => r.channel === c).length;

  return (
    <>
      <PageHeader title={title} subtitle={why}>
        <Link href="/segments" className="link text-sm">← Back to Segments &amp; Activation</Link>
      </PageHeader>
      <Flash msg={sp.msg} />

      <Card title="Who will receive it" className="mb-6">
        <div className="grid gap-3 text-center text-sm sm:grid-cols-5">
          <Box n={recipients.length} label="Recipients (reachable)" tone="bg-emerald-50" />
          <Box n={byChannel("email")} label="by email" tone="bg-slate-50" />
          <Box n={byChannel("whatsapp_sms")} label="by WhatsApp / SMS" tone="bg-slate-50" />
          <Box n={byChannel("social_ads")} label="via social ads audience" tone="bg-slate-50" />
          {journey ? <Box n={heldOut} label="Control: held out, nothing sent" tone="bg-amber-50" /> : <Box n={excluded} label="Excluded (no consent / suppressed)" tone="bg-rose-50" />}
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Each person is contacted only on the channel they agreed to. People without consent, suppressed or merged are never on this list. The list is recalculated when you press
          Send, so it is always current. Contact rules: at most one message per person every {CAP_DAYS} days (segments and journey together), never the same
          message twice, the day-21 journey goes first, and the most time-sensitive segment wins.
        </p>
        {waiting.length > 0 && (
          <div className="mt-2 rounded bg-amber-50 p-2 text-xs text-amber-900">
            <p className="font-semibold">Waiting, not in this send ({waiting.length}):</p>
            <ul className="mt-1 list-disc pl-4">
              {waiting.map(({ person, hold }) => (
                <li key={person.person_id}>{person.person_id} {person.full_name}: <strong>{HOLD_LABEL[hold.code]}</strong>, {hold.text}</li>
              ))}
            </ul>
            {journey && <p className="mt-1">They stay in the journey and get the message when the pause ends, if their 30-day window is still open.</p>}
          </div>
        )}
      </Card>

      {recipients.length === 0 ? (
        <Card><p className="text-sm text-slate-600">Nobody to message right now{journey && heldOut ? " (only control-group people, who are recorded when you send to the next activated group)" : ""}.</p></Card>
      ) : (
        <form action={sendCampaign}>
          <input type="hidden" name="kind" value={journey ? "journey" : "segment"} />
          <input type="hidden" name="segment_id" value={segmentId} />
          <input type="hidden" name="line" value={line} />
          <Card title="Write the message">
            <Composer
              // one composer per audience: without this key, Next keeps the text typed for another segment when you move between send pages
              key={journey ? `journey-${line}` : `segment-${segmentId}`}
              subject={template.subject}
              body={template.body}
              recipients={recipients.map((r) => ({ personId: r.person.person_id, fullName: r.person.full_name ?? "", channel: r.channel, address: r.address, firstName: r.firstName, dogName: r.dogName, service: r.service, usualService: r.usualService, otherService: r.otherService }))}
            />
          </Card>
          <Card title="Send from the CRM" className="mt-6">
            <div className="text-sm text-slate-700">
              {mode === "demo_log" ? (
                <p>
                  <strong>Demo mode.</strong> The customers are invented, so no email leaves the CRM: each message is recorded per person (status <em>logged</em>) and appears in their
                  profile. To receive the emails in your own inbox, set <code>RESEND_API_KEY</code> and <code>EMAIL_TEST_RECIPIENT</code> in Vercel (see README).
                </p>
              ) : (
                <p>
                  <strong>Test inbox mode.</strong> Every email is really sent through Resend, but to <em>your</em> test inbox, with the intended customer in the subject. WhatsApp and
                  ad-audience people are recorded; open their WhatsApp links on the next page.
                </p>
              )}
            </div>
            <div className="mt-3 flex items-center gap-3">
              <Button>Send to {recipients.length} {recipients.length === 1 ? "person" : "people"}</Button>
              {journey && heldOut > 0 && <span className="text-xs text-slate-500">+ {heldOut} control {heldOut === 1 ? "person" : "people"} recorded as held out</span>}
            </div>
          </Card>
        </form>
      )}
    </>
  );
}

const Box = ({ n, label, tone }: { n: number; label: string; tone: string }) => (
  <div className={`rounded p-3 ${tone}`}><div className="text-2xl font-semibold">{n}</div><div className="text-xs text-slate-500">{label}</div></div>
);
