import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { loadDogs, loadPersons } from "@/lib/data";
import { stripAccents } from "@/lib/normalize";
import { Badge, Button, Card, ErrorBox, Flash, LifecycleBadge, Loading, PageHeader, PasscodeField, ReachBadge, Table, Td } from "@/components/ui";
import { eur, LIFECYCLE_LABEL, LIFECYCLE_ORDER, num } from "@/lib/format";
import { addRawRecord } from "../actions";

export default function ContactsPage(props: PageProps<"/contacts">) {
  return (
    <>
      <PageHeader
        title="Contacts & Dogs"
        subtitle="One row per person_id. Every number is derived from the interactions; nothing here is typed by hand."
      />
      <Suspense fallback={<Loading />}>
        <ContactsData searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const fold = (s: string | null | undefined) => stripAccents(s ?? "").toLowerCase();

async function ContactsData({ searchParams }: { searchParams: PageProps<"/contacts">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const [stage, reach, zone, q, merged] = [one(sp.stage), one(sp.reach), one(sp.zone), one(sp.q).trim(), one(sp.merged)];
  const loaded = await Promise.all([loadPersons(), loadDogs()]).catch((e: unknown) => e as Error);
  if (loaded instanceof Error) return <ErrorBox message={loaded.message} />;
  const [persons, dogs] = loaded;

  const dogsBy = new Map<string, string[]>();
  for (const d of dogs) {
    if (d.merged_into_dog_id) continue;
    dogsBy.set(d.person_id, [...(dogsBy.get(d.person_id) ?? []), d.dog_name]);
  }
  const zones = [...new Set(persons.map((p) => p.district_or_city).filter(Boolean) as string[])].sort();
  const needle = fold(q);
  const rows = persons.filter((p) => {
    if (merged !== "1" && p.merged_into_person_id) return false;
    if (stage && p.lifecycle_stage !== stage) return false;
    if (reach === "yes" && !p.is_reachable) return false;
    if (reach === "no" && p.is_reachable) return false;
    if (zone && p.district_or_city !== zone && !(p.postal_code ?? "").startsWith(zone)) return false;
    if (needle) {
      const hay = [p.person_id, p.full_name, p.email_norm, p.phone_norm, p.postal_code, ...(dogsBy.get(p.person_id) ?? [])].map(fold).join(" ");
      if (!hay.includes(needle) && !hay.replace(/\s/g, "").includes(needle.replace(/\s/g, ""))) return false;
    }
    return true;
  });

  return (
    <>
      <Flash msg={sp.msg} />
      <form className="mb-4 flex flex-wrap items-end gap-3" method="get">
        <label>
          <span className="label">Search</span>
          <input name="q" defaultValue={q} placeholder="name, email, phone, dog, P-001" className="input w-64" />
        </label>
        <label>
          <span className="label">Lifecycle</span>
          <select name="stage" defaultValue={stage} className="input">
            <option value="">All</option>
            {LIFECYCLE_ORDER.map((s) => <option key={s} value={s}>{LIFECYCLE_LABEL[s]}</option>)}
          </select>
        </label>
        <label>
          <span className="label">Reachability</span>
          <select name="reach" defaultValue={reach} className="input">
            <option value="">All</option>
            <option value="yes">Reachable</option>
            <option value="no">Not reachable</option>
          </select>
        </label>
        <label>
          <span className="label">Zone or postal code</span>
          <input name="zone" defaultValue={zone} list="zones" placeholder="Retiro or 280" className="input w-40" />
          <datalist id="zones">{zones.map((z) => <option key={z} value={z} />)}</datalist>
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm text-slate-600">
          <input type="checkbox" name="merged" value="1" defaultChecked={merged === "1"} /> show merged ids
        </label>
        <Button>Filter</Button>
        <Link href="/contacts" className="pb-2 text-sm text-slate-500 hover:underline">Reset</Link>
      </form>

      <Card title={`${rows.length} persons`}>
        <Table head={["person_id", "Name", "Dogs", "Zone", "Lifecycle", "Reachable", "Grooming", "Daycare/hotel", "Spend", "Recency", "Future"]}>
          {rows.map((p) => (
            <tr key={p.person_id} className={p.merged_into_person_id ? "opacity-50" : "hover:bg-slate-50"}>
              <Td><Link href={`/contacts/${p.person_id}`} className="link font-mono">{p.person_id}</Link></Td>
              <Td>
                {p.full_name ?? "—"}
                {p.merged_into_person_id && <div className="text-xs text-slate-500">merged into {p.merged_into_person_id}</div>}
                {p.open_reviews > 0 && <div><Badge tone="amber">in review</Badge></div>}
              </Td>
              <Td>{(dogsBy.get(p.person_id) ?? []).join(", ") || "—"}</Td>
              <Td>{p.district_or_city ?? "—"}<div className="text-xs text-slate-500">{p.postal_code}</div></Td>
              <Td><LifecycleBadge stage={p.lifecycle_stage} /></Td>
              <Td><ReachBadge reachable={p.is_reachable} /></Td>
              <Td className="tabular-nums">{p.grooming_count}</Td>
              <Td className="tabular-nums">{p.daycare_hotel_count}</Td>
              <Td className="tabular-nums">{eur(p.total_spend_eur)}</Td>
              <Td className="tabular-nums">{p.recency_days == null ? "—" : `${num(p.recency_days)} d`}</Td>
              <Td>{p.has_future_booking ? <Badge tone="blue">yes</Badge> : "—"}</Td>
            </tr>
          ))}
        </Table>
      </Card>

      <AddRawRecord />
    </>
  );
}

const field = (name: string, label: string, opts: { type?: string; placeholder?: string; options?: string[]; className?: string } = {}) => (
  <label key={name} className={opts.className}>
    <span className="label">{label}</span>
    {opts.options ? (
      <select name={name} className="input w-full">
        {opts.options.map((o) => <option key={o} value={o}>{o || "—"}</option>)}
      </select>
    ) : (
      <input name={name} type={opts.type ?? "text"} placeholder={opts.placeholder} className="input w-full" />
    )}
  </label>
);

function AddRawRecord() {
  const consent = [field("marketing_consent", "Marketing consent", { options: ["", "yes", "no"] }), field("consent_channel", "Consent channel", { options: ["", "email", "whatsapp", "social_ads"] })];
  return (
    <Card title="Add a raw record (goes through the identity rule)" className="mt-6">
      <div id="add-raw" />
      <p className="mb-3 text-sm text-slate-600">
        Type a row as it would arrive from a source, with any formatting (&quot;+34 612-345-101&quot;, upper-case email, &quot;Sra.&quot;). It is stored untouched in
        the source table, normalised, and resolved with the 4-step rule. Try an existing phone with a different name to create a cross-check.
      </p>
      <div className="grid gap-4 lg:grid-cols-3">
        <details className="rounded border border-slate-200 p-3" open>
          <summary className="cursor-pointer text-sm font-semibold">source_grooming</summary>
          <form action={addRawRecord} className="mt-3 grid grid-cols-2 gap-2">
            <input type="hidden" name="source" value="source_grooming" />
            {field("client_name", "client_name", { placeholder: "Sra. Lucía Romero" })}
            {field("phone", "phone")}
            {field("email", "email", { className: "col-span-2" })}
            {field("dog_name", "dog_name")}
            {field("breed", "breed")}
            {field("service_detail", "service_detail", { placeholder: "Full groom" })}
            {field("amount_eur", "amount_eur", { placeholder: "45" })}
            {field("requested_at", "requested_at", { type: "datetime-local" })}
            {field("appointment_at", "appointment_at", { type: "datetime-local" })}
            {field("channel", "channel", { options: ["Reception", "WhatsApp", "web"] })}
            {field("booking_status", "booking_status", { options: ["", "completed", "scheduled", "cancelled", "no_show"] })}
            {field("postal_code", "postal_code")}
            {consent}
            <div className="col-span-2 flex gap-2"><PasscodeField /><Button>Store &amp; resolve</Button></div>
          </form>
        </details>
        <details className="rounded border border-slate-200 p-3" open>
          <summary className="cursor-pointer text-sm font-semibold">source_daycare_hotel</summary>
          <form action={addRawRecord} className="mt-3 grid grid-cols-2 gap-2">
            <input type="hidden" name="source" value="source_daycare_hotel" />
            {field("owner_name", "owner_name")}
            {field("phone", "phone")}
            {field("email", "email", { className: "col-span-2" })}
            {field("dog_name", "dog_name")}
            {field("breed", "breed")}
            {field("stay_mode", "stay_mode", { options: ["daycare", "hotel"] })}
            {field("amount_eur", "amount_eur")}
            {field("requested_at", "requested_at", { type: "datetime-local" })}
            {field("check_in_at", "check_in_at", { type: "datetime-local" })}
            {field("check_out_at", "check_out_at", { type: "datetime-local" })}
            {field("channel", "channel", { options: ["WhatsApp", "Reception", "web"] })}
            {field("booking_status", "booking_status", { options: ["", "completed", "scheduled", "cancelled", "no_show"] })}
            {field("postal_code", "postal_code")}
            {consent}
            <div className="col-span-2 flex gap-2"><PasscodeField /><Button>Store &amp; resolve</Button></div>
          </form>
        </details>
        <details className="rounded border border-slate-200 p-3" open>
          <summary className="cursor-pointer text-sm font-semibold">source_web_lead</summary>
          <form action={addRawRecord} className="mt-3 grid grid-cols-2 gap-2">
            <input type="hidden" name="source" value="source_web_lead" />
            {field("contact_name", "contact_name")}
            {field("phone", "phone")}
            {field("email", "email", { className: "col-span-2" })}
            {field("dog_name", "dog_name")}
            {field("interest_service", "interest_service", { options: ["daycare", "hotel", "grooming"] })}
            {field("postal_code", "postal_code")}
            {field("submitted_at", "submitted_at", { type: "datetime-local" })}
            {field("consent_given", "consent_given", { options: ["", "yes", "no"] })}
            {field("consent_channel", "consent_channel", { options: ["", "email", "whatsapp", "social_ads"] })}
            <div className="col-span-2 flex gap-2"><PasscodeField /><Button>Store &amp; resolve</Button></div>
          </form>
        </details>
      </div>
    </Card>
  );
}
