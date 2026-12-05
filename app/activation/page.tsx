import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { supabase, fetchAll } from "@/lib/supabase/server";
import { applyCriteria, countSegment, type Criteria } from "@/lib/segments";
import { Card, ErrorBox, Loading, PageHeader, Stat } from "@/components/ui";
import { num, pct } from "@/lib/format";

export default function ActivationPage() {
  return (
    <>
      <PageHeader
        title="Activation plan"
        subtitle="A CRM nobody activates is a filing cabinet. Two working segments and one journey trigger, each with its audience computed live from the data. Nothing is sent from here."
      />
      <Suspense fallback={<Loading />}>
        <Activation />
      </Suspense>
    </>
  );
}

// Journey entry rule: first paid visit 30–60 days ago and no second one yet.
const ONBOARDING: Criteria = { firstPurchaseMinDays: 30, firstPurchaseMaxDays: 60, maxPaidCount: 1 };
const isControl = (id: number) => id % 10 === 0; // deterministic 10% hold-out

async function Activation() {
  await connection();
  const loaded = await (async () => {
    const sb = supabase();
    const { data: presets } = await sb.from("segment").select("segment_id,name,channel,criteria").eq("is_preset", true).order("segment_id");
    const find = (n: string) => presets?.find((p) => p.name.startsWith(n));
    const crossSell = find("Groomed with us");
    const winBack = find("Win-back");
    const [crossCount, winCount] = await Promise.all([
      crossSell ? countSegment(sb, "email", crossSell.criteria as Criteria) : 0,
      winBack ? countSegment(sb, "email", winBack.criteria as Criteria) : 0,
    ]);
    const entrants = await fetchAll<{ contact_id: number }>((a, b) =>
      applyCriteria(sb.from("audience_email").select("contact_id"), ONBOARDING).order("contact_id").range(a, b),
    );
    const control = entrants.filter((e) => isControl(e.contact_id)).length;
    const { count: notReachable } = await applyCriteria(
      sb.from("contact_profile").select("contact_id", { count: "exact", head: true }).eq("email_reachable", false),
      ONBOARDING,
    );
    return { presets, crossSell, winBack, crossCount, winCount, entrants, control, notReachable };
  })().catch((e: unknown) => e as Error);
  if (loaded instanceof Error) return <ErrorBox message={loaded.message} />;
  const { presets, crossSell, winBack, crossCount, winCount, entrants, control, notReachable } = loaded;
  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Segment 1 · Cross-sell">
          <h3 className="text-lg font-semibold">Groomed with us, never seen by our vets</h3>
          <p className="mt-1 text-sm text-slate-600">
            <strong>Data condition:</strong> active care customer (new or repeat) who uses grooming and has never had a vet visit.
            Built from our own base: {""}
            families that use both grooming and the vet are our most valuable persona.
          </p>
          <p className="mt-2 text-sm text-slate-600"><strong>Play:</strong> email with a first check-up offer booked the same day as the next grooming.</p>
          <p className="mt-2 text-sm text-slate-600"><strong>How we know it worked:</strong> share of the audience with a vet visit within 90 days, vs. a 10% hold-out.</p>
          <div className="mt-3 flex items-center justify-between">
            <span className="text-3xl font-semibold tabular-nums">{num(crossCount)}</span>
            {crossSell && <Link href={`/segments/${crossSell.segment_id}`} className="text-sm text-amber-700 underline">Open the rule →</Link>}
          </div>
        </Card>
        <Card title="Segment 2 · Reactivation">
          <h3 className="text-lg font-semibold">Win-back: no visit in 9 months</h3>
          <p className="mt-1 text-sm text-slate-600"><strong>Data condition:</strong> consented contact with no interaction of any kind in the last 270 days.</p>
          <p className="mt-2 text-sm text-slate-600">
            <strong>Play:</strong> two emails maximum (“We miss Luna!” with the dog&apos;s name), then a defined stop: whoever ignores both is suppressed for 6 months.
          </p>
          <p className="mt-2 text-sm text-slate-600"><strong>How we know it worked:</strong> reactivation rate (any paid visit within 60 days) vs. hold-out.</p>
          <div className="mt-3 flex items-center justify-between">
            <span className="text-3xl font-semibold tabular-nums">{num(winCount)}</span>
            {winBack && <Link href={`/segments/${winBack.segment_id}`} className="text-sm text-amber-700 underline">Open the rule →</Link>}
          </div>
        </Card>
      </div>

      <Card title="Journey trigger · Second-visit onboarding">
        <p className="mb-4 text-sm text-slate-600">
          The second visit is where the relationship actually starts. A family that comes back a second time becomes a repeat
          customer; one that does not usually never returns.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <Spec label="Event that starts it">A contact&apos;s first paid interaction (grooming, boarding, daycare, vet or shop) is recorded.</Spec>
          <Spec label="Who enters">30 days after that first paid visit, if there is still no second one, and the contact has email consent and a usable email.</Spec>
          <Spec label="Who is excluded">
            Anyone without email consent (enforced by the audience view) · anyone who books a second visit (they exit immediately) · merged identifiers ·
            shelter applicants who never paid (they get the adoption journey instead) · anyone who entered this journey before.
          </Spec>
          <Spec label="Control group">
            10% hold-out, chosen deterministically: contact_id ending in 0. They receive nothing. Success metric: second paid visit within 60 days of entry,
            treatment vs. control. The journey works only if the treatment rate beats the control rate.
          </Spec>
          <Spec label="Messages">Day 30: “How was {"{dog}"}&apos;s first visit?” + booking link. Day 45: service the family has not tried yet. Stop at day 60.</Spec>
          <Spec label="Window">Entrants are evaluated every day; this page shows who would enter today.</Spec>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="Would enter today" value={num(entrants.length)} hint="first purchase 30–60 days ago, only one" />
          <Stat label="Treatment (90%)" value={num(entrants.length - control)} />
          <Stat label="Control (10%)" value={num(control)} hint={pct(control, entrants.length)} />
          <Stat label="Excluded: no consent" value={num(notReachable)} hint="same condition, not reachable" />
        </div>
      </Card>

      <Card title="Other plays already defined as live segments">
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
          {(presets ?? [])
            .filter((p) => p !== crossSell && p !== winBack)
            .map((p) => (
              <li key={p.segment_id}>
                <Link href={`/segments/${p.segment_id}`} className="underline">{p.name}</Link> ({p.channel.toUpperCase()})
              </li>
            ))}
        </ul>
      </Card>
    </div>
  );
}

function Spec({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md bg-slate-50 p-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-sm text-slate-800">{children}</div>
    </div>
  );
}
