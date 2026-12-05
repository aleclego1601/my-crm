import { Suspense } from "react";
import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import { supabase } from "@/lib/supabase/server";
import { Badge, Card, ConsentBadge, ErrorBox, LifecycleBadge, Loading, Table, Td } from "@/components/ui";
import { date, eur, num, METHOD_LABEL, SOURCE_LABEL, WEEKDAYS } from "@/lib/format";
import { SOURCES } from "@/lib/sources";

export default function ContactPage(props: PageProps<"/contacts/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <ContactDetail params={props.params} />
    </Suspense>
  );
}

// the identity columns of each source, shown exactly as they arrived
const RAW_IDENTITY_COLUMNS: Record<string, string[]> = {
  bookings: ["owner_name", "email", "phone", "city"],
  vet: ["owner_full_name", "mobile", "city", "microchip"],
  shop: ["customer_email"],
  adoptions: ["applicant_name", "email", "phone", "city"],
};

const TYPE_ICON: Record<string, string> = {
  boarding: "🏨", grooming: "✂️", daycare: "🎾", vet_visit: "🩺", shop_purchase: "🛍️", adoption_application: "🏠",
};

async function ContactDetail({ params }: { params: PageProps<"/contacts/[id]">["params"] }) {
  const { id: idParam } = await params;
  const id = Number(idParam);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const r = await loadContact(id).catch((e: unknown) => e as Error);
  if (r instanceof Error) {
    unstable_rethrow(r);
    return <ErrorBox message={r.message} />;
  }
  if (r.kind === "merged") {
    const { contact, survivor, log } = r;
    return (
      <Card title={`Contact #${id} is a merged identifier`}>
        <p className="text-sm text-slate-700">
          This identifier was merged into{" "}
          <Link href={`/contacts/${survivor}`} className="font-semibold text-amber-700 underline">contact #{survivor}</Link>{" "}
          on {date(contact.merged_at)}. It is kept, pointing at the survivor, so anything that still references #{id} keeps working.
        </p>
        {log?.[0] && <p className="mt-2 text-sm text-slate-600">Reason: {log[0].reason} (pass {log[0].match_pass ?? "manual"}).</p>}
      </Card>
    );
  }
  const { contact, p, interactions, links, rawByKey, consents, dogs, merges, reviews } = r;
  const name = [contact.first_name, contact.last_name].filter(Boolean).join(" ") || "No name captured";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <Link href="/contacts" className="text-sm text-slate-500 hover:underline">← Contacts</Link>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900">{name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <span className="font-mono">CRM id #{contact.contact_id}</span>
            <LifecycleBadge stage={p?.lifecycle_stage ?? null} />
            {p?.value_cluster && <Badge tone="blue">{p.value_cluster}</Badge>}
            {p?.service_persona && <Badge>{p.service_persona}</Badge>}
            {p?.is_adopter && <Badge tone="violet">Adopted from our shelter</Badge>}
            {links.some((l) => l.flagged) && <Badge tone="amber">Flagged identity</Badge>}
          </div>
        </div>
        <div className="flex gap-2">
          <ConsentBadge channel="email" status={p?.consent_email ?? null} reachable={contact.email_norm != null} />
          <ConsentBadge channel="sms" status={p?.consent_sms ?? null} reachable={contact.phone_norm != null} />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Golden record">
          <dl className="grid grid-cols-3 gap-y-2 text-sm">
            <dt className="text-slate-500">Email</dt><dd className="col-span-2 break-all">{contact.email_norm ?? "—"}</dd>
            <dt className="text-slate-500">Phone</dt><dd className="col-span-2">{contact.phone_norm ?? "—"}</dd>
            <dt className="text-slate-500">City</dt><dd className="col-span-2">{contact.city ?? "—"}</dd>
            <dt className="text-slate-500">First seen</dt><dd className="col-span-2">{date(p?.first_seen_at)} via {SOURCE_LABEL[p?.acquisition_source] ?? "—"}</dd>
            <dt className="text-slate-500">Created</dt><dd className="col-span-2">{date(contact.created_at)}</dd>
          </dl>
          <p className="mt-3 text-xs text-slate-500">Values are normalised. What each source actually typed is in the table below.</p>
        </Card>
        <Card title="Derived attributes (computed, never typed)">
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-slate-500">Days since last visit</dt><dd className="tabular-nums">{num(p?.days_since_last_interaction)}</dd>
            <dt className="text-slate-500">Paid visits (all time)</dt><dd className="tabular-nums">{num(p?.paid_count)}</dd>
            <dt className="text-slate-500">Paid visits (12 m)</dt><dd className="tabular-nums">{num(p?.frequency_12m)}</dd>
            <dt className="text-slate-500">Lifetime value</dt><dd className="tabular-nums">{eur(p?.total_value_eur)}</dd>
            <dt className="text-slate-500">Value, last 12 m</dt><dd className="tabular-nums">{eur(p?.value_12m_eur)}</dd>
            <dt className="text-slate-500">RFM score</dt><dd className="tabular-nums">{p?.r_score ? `R${p.r_score} F${p.f_score} M${p.m_score}` : "—"}</dd>
            <dt className="text-slate-500">Value decile</dt><dd>{p?.value_decile ? `${p.value_decile} of 10` : "—"}</dd>
            <dt className="text-slate-500">Usual grooming day</dt><dd>{p?.grooming_weekday ? WEEKDAYS[Number(p.grooming_weekday)] : "—"}</dd>
            <dt className="text-slate-500">Next vaccination due</dt><dd>{date(p?.next_vet_due)}</dd>
          </dl>
        </Card>
        <Card title="Dogs">
          {dogs.length === 0 && <p className="text-sm text-slate-500">No dog recorded yet.</p>}
          <ul className="space-y-2 text-sm">
            {dogs.map((d) => (
              <li key={d.dog_name} className="flex justify-between gap-2">
                <span>🐶 <strong>{d.dog_name}</strong> <span className="text-slate-500">{d.breed ?? ""}</span></span>
                <span className="text-xs text-slate-500">{d.visits} visits{d.microchip ? ` · chip …${String(d.microchip).slice(-4)}` : ""}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 border-t border-slate-100 pt-3">
            <h3 className="mb-2 text-xs font-semibold uppercase text-slate-500">Consent history</h3>
            <ul className="space-y-1 text-xs">
              {consents.map((c) => (
                <li key={c.consent_id}>
                  {date(c.captured_at)} · {c.channel.toUpperCase()} <strong className={c.status === "granted" ? "text-emerald-700" : "text-rose-700"}>{c.status}</strong> via {SOURCE_LABEL[c.source_name]}
                  {c.confirmed_at ? " · confirmed" : ""}
                </li>
              ))}
              {consents.length === 0 && <li className="text-slate-500">Never asked. Not reachable for marketing.</li>}
            </ul>
          </div>
        </Card>
      </div>

      <Card title={`Sources resolved into this contact (${links.length} rows)`}>
        <Table head={["Source", "Row id", "As it arrived (untouched)", "Rule that joined it", "Score", ""]} dense>
          {links.map((l) => {
            const raw = rawByKey.get(`${l.source_name}:${l.source_row_id}`);
            return (
              <tr key={l.link_id}>
                <Td className="whitespace-nowrap">{SOURCE_LABEL[l.source_name]}</Td>
                <Td className="font-mono text-xs">{l.source_row_id}</Td>
                <Td>
                  <div className="flex flex-wrap gap-1">
                    {RAW_IDENTITY_COLUMNS[l.source_name].map((col) => (
                      <code key={col} title={col} className="whitespace-pre rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">
                        {raw?.[col] ? `"${raw[col]}"` : `${col}: empty`}
                      </code>
                    ))}
                  </div>
                </Td>
                <Td className="text-xs">{METHOD_LABEL[l.match_method] ?? l.match_method}</Td>
                <Td className="tabular-nums text-xs">{Number(l.match_score).toFixed(2)}</Td>
                <Td>
                  <div className="flex gap-1">
                    {l.flagged && <Badge tone="amber">flagged</Badge>}
                    {l.duplicate_of_row_id && <Badge tone="slate">duplicate of {l.duplicate_of_row_id}</Badge>}
                    {l.original_contact_id !== l.contact_id && <Badge tone="blue">from #{l.original_contact_id}</Badge>}
                  </div>
                </Td>
              </tr>
            );
          })}
        </Table>
        {merges.length > 0 && (
          <div className="mt-4 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
            <strong>Merged into this contact:</strong>{" "}
            {merges.map((m) => (
              <span key={m.merge_id} className="mr-3">
                <Link href={`/contacts/${m.merged_id}`} className="underline">#{m.merged_id}</Link> ({m.reason}{m.undone_at ? ", undone" : ""})
              </span>
            ))}
          </div>
        )}
        {reviews.length > 0 && (
          <div className="mt-3 rounded-md bg-sky-50 p-3 text-sm text-sky-900">
            This contact has {reviews.length} pending identity suggestion(s).{" "}
            <Link href="/identity#review" className="underline">Review them →</Link>
          </div>
        )}
      </Card>

      <Card title={`Timeline: every interaction, from every source (${interactions.length})`}>
        <ol className="relative space-y-3 border-l border-slate-200 pl-5">
          {interactions.map((i) => (
            <li key={i.interaction_id} className="text-sm">
              <span className="absolute -left-2 mt-0.5 text-xs">{TYPE_ICON[i.type] ?? "•"}</span>
              <div className="flex flex-wrap items-baseline gap-x-3">
                <span className="w-28 shrink-0 text-xs tabular-nums text-slate-500">{date(i.occurred_at)}</span>
                <span className="font-medium capitalize text-slate-900">{String(i.type).replace(/_/g, " ")}</span>
                {i.detail && <span className="text-slate-600">{i.detail}</span>}
                {i.dog_name && <span className="text-slate-500">· {i.dog_name}</span>}
                {i.amount_eur != null && <span className="tabular-nums text-slate-900">{eur(i.amount_eur)}</span>}
                <span className="text-xs text-slate-400">{SOURCE_LABEL[i.source_name]} · {i.source_row_id}</span>
              </div>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

async function loadContact(id: number) {
  const sb = supabase();
  const { data: contact, error } = await sb.from("contact").select("*").eq("contact_id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!contact) notFound();

  // A dead identifier still resolves: show where it went.
  if (contact.merged_into) {
    let survivor = contact.merged_into as number;
    for (let i = 0; i < 10; i++) {
      const { data: next } = await sb.from("contact").select("merged_into").eq("contact_id", survivor).single();
      if (!next?.merged_into) break;
      survivor = next.merged_into;
    }
    const { data: log } = await sb.from("merge_log").select("*").eq("merged_id", id).is("undone_at", null).order("merged_at", { ascending: false }).limit(1);
    return { kind: "merged" as const, contact, survivor, log };
  }

  const [profileRes, interRes, linkRes, consentRes, dogRes, mergedRes, reviewRes] = await Promise.all([
    sb.from("contact_profile").select("*").eq("contact_id", id).maybeSingle(),
    sb.from("interaction").select("*").eq("contact_id", id).order("occurred_at", { ascending: false }),
    sb.from("contact_source_link").select("*").eq("contact_id", id).order("source_name").order("source_row_id"),
    sb.from("consent_record").select("*").eq("contact_id", id).order("captured_at", { ascending: false }),
    sb.from("contact_dog").select("*").eq("contact_id", id),
    sb.from("merge_log").select("*").eq("survivor_id", id).order("merged_at", { ascending: false }),
    sb.from("review_queue").select("*").or(`contact_id.eq.${id},candidate_contact_id.eq.${id}`).eq("status", "pending"),
  ]);
  for (const r of [profileRes, interRes, linkRes, consentRes, dogRes, mergedRes, reviewRes]) if (r.error) throw new Error(r.error.message);
  const p = profileRes.data;
  const interactions = interRes.data ?? [];
  const links = linkRes.data ?? [];

  // raw source rows, untouched
  const rawByKey = new Map<string, Record<string, string | null>>();
  await Promise.all(
    SOURCES.map(async (s) => {
      const ids = links.filter((l) => l.source_name === s.name).map((l) => l.source_row_id);
      if (!ids.length) return;
      const { data } = await sb.from(s.table).select("*").in(s.idColumn, ids);
      for (const r of data ?? []) rawByKey.set(`${s.name}:${r[s.idColumn]}`, r);
    }),
  );

  return { kind: "full" as const, contact, p, interactions, links, rawByKey, consents: consentRes.data ?? [], dogs: dogRes.data ?? [], merges: mergedRes.data ?? [], reviews: reviewRes.data ?? [] };
}

