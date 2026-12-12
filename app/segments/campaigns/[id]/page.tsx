import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { loadCampaigns, loadDogs, loadPersons } from "@/lib/data";
import { mailtoLink, personalize, toRecipients, whatsappLink, withFooter } from "@/lib/campaigns";
import { Badge, Card, ErrorBox, Flash, Loading, PageHeader, Table, Td } from "@/components/ui";
import { dateTime } from "@/lib/format";

export default function CampaignPage(props: PageProps<"/segments/campaigns/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <CampaignData params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}

const STATUS_TONE = { sent: "green", logged: "blue", failed: "red", held_out: "amber" } as const;
const STATUS_TEXT = { sent: "sent (test inbox)", logged: "recorded", failed: "failed", held_out: "held out (control)" } as const;

async function CampaignData({ params, searchParams }: { params: PageProps<"/segments/campaigns/[id]">["params"]; searchParams: PageProps<"/segments/campaigns/[id]">["searchParams"] }) {
  await connection();
  const { id } = await params;
  const { msg } = await searchParams;
  const loaded = await Promise.all([loadCampaigns(), loadPersons(), loadDogs()]).catch((e: unknown) => e as Error);
  if (loaded instanceof Error) return <ErrorBox message={loaded.message} />;
  const [{ campaigns, messages }, persons, dogs] = loaded;
  const c = campaigns.find((x) => String(x.campaign_id) === id);
  if (!c) notFound();
  const mine = messages.filter((m) => m.campaign_id === c.campaign_id);
  const personBy = new Map(persons.map((p) => [p.person_id, p]));
  const rec = new Map(toRecipients(persons, dogs).map((r) => [r.person.person_id, r]));

  return (
    <>
      <PageHeader title={c.name} subtitle={`Created ${dateTime(c.created_at)} · ${c.delivery === "demo_log" ? "demo mode (recorded in the CRM, no email left it)" : "emails delivered to the test inbox"}`}>
        <Link href="/segments#campaigns" className="link text-sm">← All campaigns</Link>
      </PageHeader>
      <Flash msg={msg} />
      <Card title="Message">
        <div className="text-sm"><strong>{c.subject}</strong></div>
        <pre className="mt-2 whitespace-pre-wrap font-sans text-sm text-slate-700">{c.body}</pre>
      </Card>
      <Card title={`Recipients (${mine.length})`} className="mt-6">
        <Table head={["person_id", "Name", "Channel", "Address", "Status", "Do it by hand"]} dense>
          {mine.map((m) => {
            const p = personBy.get(m.person_id);
            const r = rec.get(m.person_id) ?? { firstName: (p?.full_name ?? "there").split(" ")[0], dogName: "your dog" };
            const text = withFooter(personalize(c.body, r));
            return (
              <tr key={m.message_id}>
                <Td><Link href={`/contacts/${m.person_id}`} className="link font-mono">{m.person_id}</Link></Td>
                <Td>{p?.full_name}</Td>
                <Td>{m.channel}</Td>
                <Td className="font-mono text-xs">{m.to_address ?? "—"}</Td>
                <Td><Badge tone={STATUS_TONE[m.status]}>{STATUS_TEXT[m.status]}</Badge>{m.error && <div className="text-xs text-rose-700">{m.error}</div>}</Td>
                <Td>
                  {m.status !== "held_out" && m.channel === "email" && m.to_address && (
                    <a className="link text-xs" href={mailtoLink([m.to_address], personalize(c.subject, r), text)}>✉️ Open in Outlook</a>
                  )}
                  {m.status !== "held_out" && m.channel === "whatsapp_sms" && m.to_address && (
                    <a className="link text-xs" target="_blank" rel="noreferrer" href={whatsappLink(m.to_address, text)}>💬 Open WhatsApp</a>
                  )}
                  {m.channel === "social_ads" && m.status !== "held_out" && <span className="text-xs text-slate-500">Upload the segment CSV to your ads tool</span>}
                  {m.status === "held_out" && <span className="text-xs text-slate-500">Do not contact: control group</span>}
                </Td>
              </tr>
            );
          })}
        </Table>
      </Card>
    </>
  );
}
