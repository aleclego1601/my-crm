import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { supabase, fetchAll } from "@/lib/supabase/server";
import { Bar, Card, ErrorBox, Loading, PageHeader, Stat, Table, Td } from "@/components/ui";
import { eur, num, pct, LIFECYCLE_LABEL } from "@/lib/format";

export default function OverviewPage() {
  return (
    <>
      <PageHeader
        title="Overview"
        subtitle="Barkwell Canine Care runs a boarding & grooming centre, a vet clinic, a pet shop and a shelter for abandoned dogs. Each one has its own system and its own idea of who a customer is. This CRM is the single source of truth that joins them."
      />
      <Card title="Why Barkwell needs a single source of truth" className="mb-6">
        <p className="text-sm leading-6 text-slate-700">
          The same dog owner books grooming online with one email, pays at the shop with another, and is known at the vet
          only by a mobile number. Today nobody can tell that these are one family, so Barkwell cannot see which grooming
          clients have never used the vet, cannot remind owners when a vaccination is due, sends offers to people who
          never consented, and cannot tell whether the people who adopt a dog from the shelter go on to become customers.
          Counting each system separately, Barkwell believes it has far more customers than it really has. This CRM mints
          one identifier per person, records every rule it used to join the sources, keeps consent per channel, and turns
          the joined data into audiences the business can act on on Monday.
        </p>
      </Card>
      <Suspense fallback={<Loading />}>
        <OverviewData />
      </Suspense>
    </>
  );
}

type Row = {
  lifecycle_stage: string;
  value_cluster: string;
  service_persona: string;
  total_value_eur: number;
  value_12m_eur: number;
  email_reachable: boolean;
  sms_reachable: boolean;
  paid_count: number;
};

async function OverviewData() {
  await connection();
  const loaded = await (async () => {
    const sb = supabase();
    const rows = await fetchAll<Row>((a, b) =>
      sb.from("contact_profile").select("lifecycle_stage,value_cluster,service_persona,total_value_eur,value_12m_eur,email_reachable,sms_reachable,paid_count").range(a, b),
    );
    const { data: passes } = await sb.from("identity_pass_summary").select("*");
    const { data: dq } = await sb.from("dq_summary").select("*").single();

    const total = rows.length;
    const customers = rows.filter((r) => r.paid_count > 0).length;
    const revenue12 = rows.reduce((s, r) => s + Number(r.value_12m_eur), 0);
    const reachable = rows.filter((r) => r.email_reachable || r.sms_reachable).length;

    const group = (key: keyof Row) => {
      const m = new Map<string, { n: number; value: number; email: number }>();
      for (const r of rows) {
        const k = String(r[key]);
        const g = m.get(k) ?? { n: 0, value: 0, email: 0 };
        g.n++;
        g.value += Number(r.total_value_eur);
        if (r.email_reachable) g.email++;
        m.set(k, g);
      }
      return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
    };
    const lifecycle = ["prospect", "new_customer", "repeat", "lapsed"].map((k) => [k, rows.filter((r) => r.lifecycle_stage === k).length] as const);
    const maxLc = Math.max(...lifecycle.map(([, n]) => n));
    const p = (passes ?? []) as { match_pass: number; match_method: string; source_rows: number }[];
    const rowsBy = (m: string) => p.filter((x) => x.match_method === m).reduce((s, x) => s + Number(x.source_rows), 0);
    return { dq, total, customers, revenue12, reachable, group, lifecycle, maxLc, rowsBy };
  })().catch((e: unknown) => e as Error);
  if (loaded instanceof Error) return <ErrorBox message={loaded.message} />;
  const { dq, total, customers, revenue12, reachable, group, lifecycle, maxLc, rowsBy } = loaded;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <Stat label="People (unique)" value={num(total)} hint={`from ${num(dq?.total_source_rows)} source rows`} />
        <Stat label="Paying customers" value={num(customers)} hint={`${pct(customers, total)} of people`} />
        <Stat label="Prospects" value={num(total - customers)} hint="never paid: shelter applicants" />
        <Stat label="Revenue, last 12 months" value={eur(revenue12)} hint="care + vet + shop" />
        <Stat label="Reachable (any channel)" value={num(reachable)} hint={`${pct(reachable, total)} with consent + address`} />
      </div>

      <Card title="The identity sentence">
        <p className="text-sm leading-6 text-slate-700">
          Of <strong>{num(dq?.total_source_rows)}</strong> source rows, <strong>{num(rowsBy("email_exact"))}</strong> joined an existing person on email,{" "}
          <strong>{num(rowsBy("new_contact_email"))}</strong> minted a new person from a new email, <strong>{num(rowsBy("phone_exact"))}</strong> joined on phone,{" "}
          <strong>{num(dq?.contacts_merged)}</strong> contacts were merged and flagged because two emails shared one phone,{" "}
          <strong>{num(rowsBy("new_contact_review"))}</strong> were queued for human review and <strong>{num(rowsBy("new_contact"))}</strong> matched nothing.
          Result: <strong>{num(total)}</strong> real people, not {num(dq?.total_source_rows)}.{" "}
          <Link href="/identity" className="text-amber-700 underline">See the rule →</Link>
        </p>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Lifecycle stage (derived)">
          <div className="space-y-3">
            {lifecycle.map(([k, n]) => (
              <div key={k}>
                <div className="mb-1 flex justify-between text-sm">
                  <Link href={`/contacts?stage=${k}`} className="font-medium text-slate-800 hover:underline">{LIFECYCLE_LABEL[k]}</Link>
                  <span className="tabular-nums text-slate-600">{num(n)} · {pct(n, total)}</span>
                </div>
                <Bar value={n} max={maxLc} tone="bg-amber-500" />
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-slate-500">
            Prospect = never paid. New customer = 1 paid visit. Repeat = 2+ paid visits. Lapsed = no paid visit in 365 days.
          </p>
        </Card>

        <Card title="Value clusters (RFM)">
          <Table head={["Cluster", "People", "Avg. lifetime value", "Email reachable"]} dense>
            {group("value_cluster").map(([k, g]) => (
              <tr key={k}>
                <Td><Link className="hover:underline" href={`/contacts?cluster=${encodeURIComponent(k)}`}>{k}</Link></Td>
                <Td className="tabular-nums">{num(g.n)}</Td>
                <Td className="tabular-nums">{eur(g.value / g.n)}</Td>
                <Td className="tabular-nums">{pct(g.email, g.n)}</Td>
              </tr>
            ))}
          </Table>
          <p className="mt-3 text-xs text-slate-500">
            Recency, frequency and monetary value scored 1–5 among paying contacts. Champions = 4+ on all three.
          </p>
        </Card>
      </div>

      <Card title="Service personas: what each family uses us for">
        <Table head={["Persona", "People", "Share", "Avg. lifetime value", "Email reachable"]} dense>
          {group("service_persona").map(([k, g]) => (
            <tr key={k}>
              <Td>{k}</Td>
              <Td className="tabular-nums">{num(g.n)}</Td>
              <Td className="tabular-nums">{pct(g.n, total)}</Td>
              <Td className="tabular-nums">{eur(g.value / g.n)}</Td>
              <Td className="tabular-nums">{pct(g.email, g.n)}</Td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
