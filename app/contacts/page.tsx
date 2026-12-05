import { Suspense } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase/server";
import { Card, ConsentBadge, ErrorBox, LifecycleBadge, Loading, PageHeader, Table, Td } from "@/components/ui";
import { eur, num, date, SOURCE_LABEL } from "@/lib/format";
import { VALUE_CLUSTERS } from "@/lib/segments";

const PAGE_SIZE = 25;

export default function ContactsPage(props: PageProps<"/contacts">) {
  return (
    <>
      <PageHeader
        title="Contacts"
        subtitle="One row per real person, customer or prospect. Merged (dead) identifiers are hidden here; they still resolve if you open them by id."
      />
      <Suspense fallback={<Loading />}>
        <ContactsTable searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

async function ContactsTable({ searchParams }: { searchParams: PageProps<"/contacts">["searchParams"] }) {
  const sp = await searchParams;
  const q = one(sp.q).trim();
  const stage = one(sp.stage);
  const cluster = one(sp.cluster);
  const page = Math.max(1, Number(one(sp.page)) || 1);

  const loaded = await (async () => {
    const sb = supabase();
    let query = sb
      .from("contact_profile")
      .select(
        "contact_id,full_name,email_norm,phone_norm,city,lifecycle_stage,value_cluster,total_value_eur,last_interaction_at,consent_email,consent_sms,email_reachable,sms_reachable,sources",
        { count: "exact" },
      );
    if (q) {
      // strip characters that have a meaning in the PostgREST filter syntax
      const safe = q.replace(/[,()*%"\\]/g, " ").trim();
      const digits = safe.replace(/\D/g, "");
      const ors = [`full_name.ilike."*${safe}*"`, `email_norm.ilike."*${safe.toLowerCase()}*"`];
      if (digits.length >= 3) ors.push(`phone_norm.ilike.*${digits.slice(-9)}*`);
      if (/^\d+$/.test(safe)) ors.push(`contact_id.eq.${safe}`);
      query = query.or(ors.join(","));
    }
    if (stage) query = query.eq("lifecycle_stage", stage);
    if (cluster) query = query.eq("value_cluster", cluster);
    const from = (page - 1) * PAGE_SIZE;
    const { data, count, error } = await query.order("contact_id").range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));
    const link = (p: number) => {
      const u = new URLSearchParams();
      if (q) u.set("q", q);
      if (stage) u.set("stage", stage);
      if (cluster) u.set("cluster", cluster);
      u.set("page", String(p));
      return `/contacts?${u}`;
    };
    return { data, count, pages, link };
  })().catch((e: unknown) => e as Error);
  if (loaded instanceof Error) return <ErrorBox message={loaded.message} />;
  const { data, count, pages, link } = loaded;
  return (
    <Card>
      <form className="mb-4 flex flex-wrap gap-2" action="/contacts">
        <input
          name="q"
          defaultValue={q}
          placeholder="Search name, email, phone or id…"
          className="min-w-64 flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <select name="stage" defaultValue={stage} className="rounded-md border border-slate-300 px-2 py-2 text-sm">
          <option value="">All stages</option>
          <option value="prospect">Prospect</option>
          <option value="new_customer">New customer</option>
          <option value="repeat">Repeat</option>
          <option value="lapsed">Lapsed</option>
        </select>
        <select name="cluster" defaultValue={cluster} className="rounded-md border border-slate-300 px-2 py-2 text-sm">
          <option value="">All value clusters</option>
          {VALUE_CLUSTERS.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <button className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white">Search</button>
        {(q || stage || cluster) && (
          <Link href="/contacts" className="px-2 py-2 text-sm text-slate-600 underline">Clear</Link>
        )}
      </form>
      <p className="mb-2 text-sm text-slate-600">{num(count)} contacts</p>
      <Table head={["ID", "Name", "Email", "Phone", "Stage", "Cluster", "Lifetime value", "Last seen", "Consent", "Sources"]}>
        {(data ?? []).map((c) => (
          <tr key={c.contact_id} className="hover:bg-slate-50">
            <Td className="font-mono text-xs text-slate-500">#{c.contact_id}</Td>
            <Td>
              <Link href={`/contacts/${c.contact_id}`} className="font-medium text-slate-900 hover:underline">
                {c.full_name || <span className="italic text-slate-400">no name captured</span>}
              </Link>
              <div className="text-xs text-slate-500">{c.city ?? ""}</div>
            </Td>
            <Td className="text-xs">{c.email_norm ?? <span className="text-slate-400">—</span>}</Td>
            <Td className="whitespace-nowrap text-xs">{c.phone_norm ?? <span className="text-slate-400">—</span>}</Td>
            <Td><LifecycleBadge stage={c.lifecycle_stage} /></Td>
            <Td className="text-xs">{c.value_cluster}</Td>
            <Td className="tabular-nums">{eur(c.total_value_eur)}</Td>
            <Td className="whitespace-nowrap text-xs">{date(c.last_interaction_at)}</Td>
            <Td>
              <div className="flex flex-col gap-1">
                <ConsentBadge channel="email" status={c.consent_email} reachable={c.email_norm != null} />
                <ConsentBadge channel="sms" status={c.consent_sms} reachable={c.phone_norm != null} />
              </div>
            </Td>
            <Td className="text-xs text-slate-600">{(c.sources ?? []).map((s: string) => SOURCE_LABEL[s] ?? s).join(", ")}</Td>
          </tr>
        ))}
      </Table>
      <div className="mt-4 flex items-center justify-between text-sm">
        <span className="text-slate-600">Page {page} of {pages}</span>
        <div className="flex gap-2">
          {page > 1 && <Link className="rounded border border-slate-300 px-3 py-1" href={link(page - 1)}>← Previous</Link>}
          {page < pages && <Link className="rounded border border-slate-300 px-3 py-1" href={link(page + 1)}>Next →</Link>}
        </div>
      </div>
      <p className="mt-4 text-xs text-slate-500">
        Consent: ✓ granted · ✗ refused or withdrawn · ? never asked. A contact is only reachable on a channel with consent AND a usable address.
      </p>
    </Card>
  );
}
