import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { supabase } from "@/lib/supabase/server";
import { loadCampaigns, loadInteractions, loadPersons, loadReferenceDate, loadSegments } from "@/lib/data";
import { evaluateTrigger } from "@/lib/trigger";
import { matchesBehaviour, unreachableReasons, type Criteria } from "@/lib/segments";
import { SOURCE_BY_NAME, type SourceName } from "@/lib/sources";
import type { Dog, Link as SourceLink, Person } from "@/lib/types";
import {
  Badge, Button, Card, ErrorBox, Flash, LifecycleBadge, Loading, MethodBadge, PageHeader, ReachBadge, ReviewBadge, StatusBadge, Table, Td,
} from "@/components/ui";
import { units, CHANNEL_LABEL, CONSENT_CHANNEL_LABEL, date, dateTime, eur, num, SOURCE_LABEL, TYPE_ICON } from "@/lib/format";
import { addInteraction, setInteractionStatus, suppressPerson, updateConsent, updateDog } from "../../actions";
import { CAP_DAYS } from "@/lib/contact-policy";
import { stageOf, STAGE_BY_KEY } from "@/lib/lifecycle";

export default function PersonPage(props: PageProps<"/contacts/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <PersonDetail params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

type Loaded = {
  person: Person;
  persons: Person[];
  dogs: Dog[];
  links: SourceLink[];
  raw: Record<string, Record<string, string | null>>;
  consents: { consent_marketing: boolean; consent_channel: string; captured_at: string; source_name: string }[];
  merges: { survivor_id: string; merged_id: string; reason: string; merged_at: string; undone_at: string | null }[];
  interactions: Awaited<ReturnType<typeof loadInteractions>>;
  segments: Awaited<ReturnType<typeof loadSegments>>;
  messages: (Awaited<ReturnType<typeof loadCampaigns>>["messages"][number] & { campaign?: Awaited<ReturnType<typeof loadCampaigns>>["campaigns"][number] })[];
  ref: string;
};

async function load(id: string): Promise<Loaded | null> {
  const sb = supabase();
  const [persons, allInteractions, segments, ref, camp] = await Promise.all([loadPersons(), loadInteractions(), loadSegments(), loadReferenceDate(), loadCampaigns()]);
  const person = persons.find((p) => p.person_id === id);
  if (!person) return null;
  const [dogs, links, consents, merges] = await Promise.all([
    sb.from("dog").select("*").eq("person_id", id).is("merged_into_dog_id", null).order("dog_id"),
    sb.from("person_source_link").select("*").eq("person_id", id).order("link_id"),
    sb.from("consent_event").select("consent_marketing,consent_channel,captured_at,source_name").eq("person_id", id).order("captured_at", { ascending: false }),
    sb.from("merge_log").select("*").or(`survivor_id.eq.${id},merged_id.eq.${id}`).order("merged_at", { ascending: false }),
  ]);
  for (const r of [dogs, links, consents, merges]) if (r.error) throw new Error(r.error.message);
  const raw: Loaded["raw"] = {};
  for (const l of (links.data ?? []) as SourceLink[]) {
    const def = SOURCE_BY_NAME[l.source_name as SourceName];
    const { data } = await sb.from(l.source_name).select("*").eq(def.idColumn, l.source_row_id).single();
    if (data) raw[l.link_id] = data as Record<string, string | null>;
  }
  return {
    person, persons, ref, segments,
    dogs: (dogs.data ?? []) as Dog[],
    links: (links.data ?? []) as SourceLink[],
    raw,
    consents: (consents.data ?? []) as Loaded["consents"],
    merges: (merges.data ?? []) as Loaded["merges"],
    interactions: allInteractions,
    messages: camp.messages.filter((m) => m.person_id === id).map((m) => ({ ...m, campaign: camp.campaigns.find((c) => c.campaign_id === m.campaign_id) })),
  };
}

async function PersonDetail({ params, searchParams }: { params: PageProps<"/contacts/[id]">["params"]; searchParams: PageProps<"/contacts/[id]">["searchParams"] }) {
  await connection();
  const { id: raw } = await params;
  const { msg } = await searchParams;
  const id = decodeURIComponent(raw).toUpperCase();
  const r = await load(id).catch((e: unknown) => e as Error);
  if (r instanceof Error) return <ErrorBox message={r.message} />;
  if (!r) notFound();
  const { person: p, dogs, links, consents, merges, interactions, segments, ref, persons, messages } = r;

  if (p.merged_into_person_id) {
    // follow the chain to the active survivor
    let target = p.merged_into_person_id;
    for (let i = 0; i < 10; i++) {
      const next = persons.find((x) => x.person_id === target)?.merged_into_person_id;
      if (!next) break;
      target = next;
    }
    return (
      <>
        <PageHeader title={`${p.person_id} · ${p.full_name ?? "Unnamed"}`} subtitle="Merged identifier" />
        <Flash msg={msg} />
        <Card>
          <p className="text-sm text-slate-700">
            {p.person_id} was merged into <Link href={`/contacts/${target}`} className="link">{target}</Link>. It is not deleted: it keeps
            merged_into_person_id = {p.merged_into_person_id}, so any old reference still resolves to the right person. Its rows, dogs and consent now live on {target}.
          </p>
          {merges[0] && <p className="mt-2 text-sm text-slate-500">Reason: {merges[0].reason} ({dateTime(merges[0].merged_at)}). Undo it from <Link href="/identity#merge" className="link">Identity &amp; Sources</Link>.</p>}
        </Card>
      </>
    );
  }

  const mine = interactions.filter((i) => i.person_id === p.person_id).sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
  const dogName = new Map(dogs.map((d) => [d.dog_id, d.dog_name]));
  const trig = evaluateTrigger([p], mine, ref)[0];
  const inSegments = segments.filter((s) => matchesBehaviour(p, s.criteria as Criteria));
  const reasons = unreachableReasons(p);
  const back = `/contacts/${p.person_id}`;
  const nSources = new Set(links.map((l) => l.source_name)).size;

  return (
    <>
      <PageHeader title={`${p.full_name ?? "Unnamed"} · ${p.person_id}`} subtitle={`${p.district_or_city ?? "Unknown zone"} ${p.postal_code ?? ""} · seen in ${links.length} raw ${links.length === 1 ? "row" : "rows"} from ${nSources} ${nSources === 1 ? "source" : "sources"}`}>
        <div className="flex flex-wrap items-center gap-2"><Link href="/segments" title={STAGE_BY_KEY[stageOf(p)].gets}><Badge tone="amber">Stage: {STAGE_BY_KEY[stageOf(p)].name}</Badge></Link><LifecycleBadge stage={p.lifecycle_stage} /><ReachBadge reachable={p.is_reachable} /></div>
      </PageHeader>
      <Flash msg={msg} />
      {links.filter((l) => l.review_status === "needs_review").map((l) => (
        <div key={l.link_id} className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Needs review ({l.match_method}, raw row {l.source_row_id}):</strong> {l.review_note}{" "}
          <Link href="/identity#review" className="link">Decide in Identity &amp; Sources</Link>
        </div>
      ))}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Normalised identity">
          <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-slate-500">person_id</dt><dd className="font-mono">{p.person_id}</dd>
            <dt className="text-slate-500">full_name</dt><dd>{p.full_name ?? "—"}</dd>
            <dt className="text-slate-500">name_norm</dt><dd className="font-mono">{p.name_norm ?? "—"}</dd>
            <dt className="text-slate-500">email_norm</dt><dd className="font-mono break-all">{p.email_norm ?? "—"}</dd>
            <dt className="text-slate-500">phone_norm</dt><dd className="font-mono">{p.phone_norm ?? "—"}</dd>
            <dt className="text-slate-500">postal_code</dt><dd>{p.postal_code ?? "—"}</dd>
            <dt className="text-slate-500">district_or_city</dt><dd>{p.district_or_city ?? "—"}</dd>
            <dt className="text-slate-500">merged ids</dt>
            <dd>{merges.filter((m) => m.survivor_id === p.person_id && !m.undone_at).map((m) => <Link key={m.merged_id} href={`/contacts/${m.merged_id}`} className="link mr-2">{m.merged_id}</Link>)}{!merges.some((m) => m.survivor_id === p.person_id && !m.undone_at) && "—"}</dd>
          </dl>
        </Card>

        <Card title="Derived attributes">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {[
              ["grooming_count", p.grooming_count],
              ["daycare_count", p.daycare_count],
              ["total_visits", p.total_visits],
              ["total_spend_eur", eur(p.total_spend_eur)],
              ["recency_days", p.recency_days == null ? "—" : num(p.recency_days)],
              ["has_future_booking", p.has_future_booking ? "true" : "false"],
            ].map(([k, v]) => (
              <div key={String(k)} className="rounded bg-slate-50 p-2">
                <dt className="font-mono text-xs text-slate-500">{k}</dt>
                <dd className="text-lg font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-slate-500">Computed from completed interactions (leads are not visits). Recency to the reference date {date(ref)}.</p>
          <div className="mt-3 text-sm">
            <span className="text-slate-500">Segment rules matched: </span>
            {inSegments.length ? inSegments.map((s) => <Badge key={s.segment_id} tone={p.is_reachable ? "green" : "slate"}>{s.name}{p.is_reachable ? "" : " (excluded)"}</Badge>) : "none"}
          </div>
          {trig && (
            <div className="mt-2 text-sm">
              <span className="text-slate-500">Journey trigger: </span>
              <Badge tone={trig.state === "entered" ? "green" : trig.state === "waiting" ? "blue" : "red"}>{trig.state}{trig.group ? ` · ${trig.group}` : ""}</Badge>
              {trig.reasons.length > 0 && <span className="ml-1 text-xs text-slate-500">{trig.reasons.join("; ")}</span>}
            </div>
          )}
        </Card>

        <Card title="Consent & reachability">
          <div id="consent" />
          <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-slate-500">consent_marketing</dt><dd>{String(p.consent_marketing)}</dd>
            <dt className="text-slate-500">consent_channel</dt><dd>{CONSENT_CHANNEL_LABEL[p.consent_channel]}</dd>
            <dt className="text-slate-500">consent_updated_at</dt><dd>{dateTime(p.consent_updated_at)}</dd>
            <dt className="text-slate-500">suppressed_flag</dt><dd>{String(p.suppressed_flag)}</dd>
            <dt className="text-slate-500">suppression_reason</dt><dd>{p.suppression_reason ?? "—"}</dd>
            <dt className="text-slate-500">is_reachable</dt><dd><ReachBadge reachable={p.is_reachable} /></dd>
          </dl>
          {reasons.length > 0 && <p className="mt-2 text-xs text-rose-700">Why not: {reasons.join("; ")}.</p>}
          <form action={updateConsent} className="mt-3 flex flex-wrap items-center gap-2">
            <input type="hidden" name="person_id" value={p.person_id} />
            <select name="consent_marketing" className="input" defaultValue={String(p.consent_marketing)}>
              <option value="true">Consent: yes</option>
              <option value="false">Consent: no</option>
            </select>
            <select name="consent_channel" className="input" defaultValue={p.consent_channel === "none" ? "email" : p.consent_channel}>
              <option value="email">email</option>
              <option value="whatsapp_sms">whatsapp_sms</option>
              <option value="social_ads">social_ads</option>
            </select>
            <Button tone="secondary">Record answer</Button>
          </form>
          <form action={suppressPerson} className="mt-2 flex flex-wrap items-center gap-2">
            <input type="hidden" name="person_id" value={p.person_id} />
            {p.suppressed_flag ? (
              <>
                <input type="hidden" name="lift" value="true" />
                <Button tone="secondary">Lift suppression</Button>
              </>
            ) : (
              <>
                <input name="reason" placeholder="Reason (e.g. unsubscribed)" className="input w-48" />
                <Button tone="danger">Suppress</Button>
              </>
            )}
          </form>
          {consents.length > 0 && (
            <details className="mt-3 text-xs text-slate-600">
              <summary className="cursor-pointer">Consent history ({consents.length})</summary>
              <ul className="mt-1 space-y-0.5">
                {consents.map((c, i) => <li key={i}>{dateTime(c.captured_at)} · {c.consent_marketing ? `yes, ${c.consent_channel}` : "no"} · {SOURCE_LABEL[c.source_name] ?? c.source_name}</li>)}
              </ul>
            </details>
          )}
        </Card>
      </div>

      <Card title={`Dogs (${dogs.length})`} className="mt-6">
        <div id="dogs" />
        <div className="grid gap-4 md:grid-cols-2">
          {dogs.map((d) => (
            <form key={d.dog_id} action={updateDog} className="rounded border border-slate-200 p-3">
              <input type="hidden" name="dog_id" value={d.dog_id} />
              <input type="hidden" name="person_id" value={p.person_id} />
              <div className="mb-2 flex items-baseline justify-between">
                <div className="text-base font-semibold">🐕 {d.dog_name} <span className="font-mono text-xs text-slate-500">{d.dog_id}</span></div>
                <span className="text-xs text-slate-500">dog_name_norm: {d.dog_name_norm}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(["breed", "size_or_age", "vaccine_status", "care_notes", "grooming_notes"] as const).map((k) => (
                  <label key={k} className={k.endsWith("notes") ? "col-span-2" : ""}>
                    <span className="label">{k}</span>
                    <input name={k} defaultValue={d[k] ?? ""} className="input w-full" />
                  </label>
                ))}
              </div>
              <div className="mt-2 flex justify-end gap-2"><Button tone="secondary">Save notes</Button></div>
            </form>
          ))}
          {!dogs.length && <p className="text-sm text-slate-500">No dog recorded yet.</p>}
        </div>
      </Card>

      <Card title="Interaction timeline" className="mt-6">
        <div id="timeline" />
        <Table head={["", "interaction_id", "Dog", "booked_at (requested)", "occurred_at", "ended_at", "Units", "Status", "Amount", "Channel", "Source", ""]} dense>
          {mine.map((i) => (
            <tr key={i.interaction_id}>
              <Td>{TYPE_ICON[i.type]} {i.type}</Td>
              <Td className="font-mono text-xs">{i.interaction_id}</Td>
              <Td>{i.dog_id ? dogName.get(i.dog_id) ?? i.dog_id : "—"}</Td>
              <Td className="whitespace-nowrap">{dateTime(i.booked_at)}</Td>
              <Td className="whitespace-nowrap">{dateTime(i.occurred_at)}</Td>
              <Td className="whitespace-nowrap">{dateTime(i.ended_at)}</Td>
              <Td>{units(i.type, i.duration_units)}</Td>
              <Td><StatusBadge status={i.status} /></Td>
              <Td className="tabular-nums">{eur(i.amount_eur)}</Td>
              <Td>{i.channel ? CHANNEL_LABEL[i.channel] : "—"}</Td>
              <Td className="text-xs">{SOURCE_LABEL[i.source_name] ?? i.source_name} <span className="font-mono">{i.source_row_id}</span></Td>
              <Td>
                {i.status === "scheduled" && (
                  <form action={setInteractionStatus} className="flex gap-1">
                    <input type="hidden" name="interaction_id" value={i.interaction_id} />
                    <input type="hidden" name="back" value={`${back}#timeline`} />
                    <Button tone="secondary" name="status" value="completed">Complete</Button>
                    <Button tone="danger" name="status" value="cancelled">Cancel</Button>
                  </form>
                )}
              </Td>
            </tr>
          ))}
        </Table>

        <form action={addInteraction} className="mt-4 grid grid-cols-2 gap-2 rounded border border-dashed border-slate-300 p-3 md:grid-cols-6">
          <input type="hidden" name="person_id" value={p.person_id} />
          <div className="col-span-2 text-sm font-semibold md:col-span-6">Add an interaction</div>
          <label><span className="label">type</span>
            <select name="type" className="input w-full"><option>grooming</option><option>daycare</option><option>lead</option></select></label>
          <label><span className="label">dog</span>
            <select name="dog_id" className="input w-full">{dogs.map((d) => <option key={d.dog_id} value={d.dog_id}>{d.dog_name}</option>)}<option value="">—</option></select></label>
          <label><span className="label">booked_at</span><input type="datetime-local" name="booked_at" className="input w-full" /></label>
          <label><span className="label">occurred_at</span><input type="datetime-local" name="occurred_at" required className="input w-full" /></label>
          <label><span className="label">ended_at (daycare pick-up)</span><input type="datetime-local" name="ended_at" className="input w-full" /></label>
          <label><span className="label">status</span>
            <select name="status" className="input w-full"><option>completed</option><option>scheduled</option><option>cancelled</option><option>no_show</option></select></label>
          <label><span className="label">amount_eur</span><input name="amount_eur" placeholder="45" className="input w-full" /></label>
          <label><span className="label">channel</span>
            <select name="channel" className="input w-full"><option value="reception_tpv">reception_tpv</option><option value="phone_whatsapp">phone_whatsapp</option><option value="web_form">web_form</option></select></label>
          <label className="col-span-2"><span className="label">detail</span><input name="detail" placeholder="Full groom" className="input w-full" /></label>
          <div className="col-span-2 flex items-end gap-2"><Button>Add</Button></div>
        </form>
      </Card>

      <Card title={`Messages from the CRM (${messages.length})`} className="mt-6">
        {(() => {
          const lastContact = messages.filter((m) => m.status === "sent" || m.status === "logged").map((m) => m.sent_at).sort().at(-1);
          if (!lastContact) return null;
          const next = new Date(Date.parse(lastContact) + CAP_DAYS * 86_400_000).toISOString().slice(0, 10);
          return (
            <p className="mb-2 text-xs text-slate-600">
              <Link href="/segments#contact-rules" className="link">Contact rules</Link>: last message on {lastContact.slice(0, 10)}, so the next marketing message is possible from{" "}
              <strong>{next}</strong> (1 message every {CAP_DAYS} days).
            </p>
          );
        })()}
        {messages.length ? (
          <Table head={["When", "Campaign", "Subject", "Channel", "Status"]} dense>
            {messages.map((m) => (
              <tr key={m.message_id}>
                <Td className="whitespace-nowrap text-xs">{dateTime(m.sent_at)}</Td>
                <Td><Link href={`/segments/campaigns/${m.campaign_id}`} className="link">{m.campaign?.name ?? m.campaign_id}</Link></Td>
                <Td className="text-xs">{m.campaign?.subject}</Td>
                <Td>{m.channel}</Td>
                <Td><Badge tone={m.status === "held_out" ? "amber" : m.status === "failed" ? "red" : "green"}>{m.status === "held_out" ? "held out (control)" : m.status === "logged" ? "recorded" : m.status}</Badge></Td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="text-sm text-slate-500">No messages yet. Campaigns are sent from Segments &amp; Activation, only to people who can be contacted.</p>
        )}
      </Card>

      <Card title="Raw source rows linked to this person" className="mt-6">
        <Table head={["link_id", "Source row", "As it arrived (name · email · phone · dog)", "→ dog_id", "→ interaction_id", "match_method", "review_status"]} dense>
          {links.map((l) => {
            const row = r.raw[l.link_id] ?? {};
            const def = SOURCE_BY_NAME[l.source_name as SourceName];
            const ia = mine.find((i) => i.source_name === l.source_name && i.source_row_id === l.source_row_id);
            return (
              <tr key={l.link_id}>
                <Td className="font-mono text-xs">{l.link_id}</Td>
                <Td>{SOURCE_LABEL[l.source_name]} <span className="font-mono text-xs">{l.source_row_id}</span></Td>
                <Td className="font-mono text-xs">{[row[def.nameColumn], row.email, row.phone, row.dog_name].map((v) => (v ? `"${v}"` : "∅")).join(" · ")}</Td>
                <Td className="font-mono text-xs">{ia?.dog_id ? `${ia.dog_id} (${dogName.get(ia.dog_id) ?? "moved"})` : "—"}</Td>
                <Td className="font-mono text-xs">{ia?.interaction_id ?? "—"}</Td>
                <Td><MethodBadge method={l.match_method} /></Td>
                <Td><ReviewBadge status={l.review_status} /></Td>
              </tr>
            );
          })}
        </Table>
      </Card>
    </>
  );
}
