import { Suspense } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase/server";
import { Badge, Card, ErrorBox, Loading, PageHeader, Table, Td } from "@/components/ui";
import { date, num, pct, METHOD_LABEL, SOURCE_LABEL } from "@/lib/format";
import { approveReview, rejectReview, undoMerge } from "./actions";

export default function IdentityPage(props: PageProps<"/identity">) {
  return (
    <>
      <PageHeader
        title="Identity resolution"
        subtitle="The rule that decides when two source rows are the same person. Written down here, applied by lib/resolve.ts, recorded on every link row."
      />
      <Card title="The rule, in five passes (strongest signal first)" className="mb-6">
        <ol className="space-y-2 text-sm text-slate-800">
          <li><Badge tone="green">Pass 1 · auto</Badge> Same normalised email (trimmed, lower-case) → same person. Score 1.0.</li>
          <li><Badge tone="green">Pass 2 · auto</Badge> Row without email, same normalised phone (+34XXXXXXXXX) as exactly one person → same person. Score 0.95.</li>
          <li><Badge tone="amber">Pass 3 · auto + flag</Badge> Two contacts with different emails share one phone → merged, the oldest id survives, the merge is flagged and logged. Score 0.8.</li>
          <li><Badge tone="violet">Pass 4 · human</Badge> Only name + city match, no email or phone in common → the row gets its own contact and goes to the review queue. Never merged automatically: namesakes exist.</li>
          <li><Badge>Pass 5</Badge> Nothing matched → its own contact, counted. Not a failure: it is the size of our identity problem.</li>
        </ol>
        <div className="mt-4 grid gap-2 text-xs text-slate-600 md:grid-cols-2">
          <p>• Rows are processed oldest first, so the id is minted when the person first appears. A row resolved by one pass is never re-matched by a later pass.</p>
          <p>• Email is an attribute, never the key: the CRM id (contact_id) belongs to no source and never changes.</p>
          <p>• We do <strong>not</strong> strip dots or +tags from emails: only Gmail treats them as equal and guessing would merge strangers.</p>
          <p>• Exact duplicate rows (same content, new id) are linked to the person but create no second interaction.</p>
          <p>• A merged contact is never deleted: it keeps pointing at the survivor (merged_into), and every merge can be undone.</p>
          <p>• Idempotent: running the ingest twice changes nothing; a merge a human undid is never redone automatically.</p>
        </div>
      </Card>
      <Suspense fallback={<Loading />}>
        <IdentityData searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

async function IdentityData({ searchParams }: { searchParams: PageProps<"/identity">["searchParams"] }) {
  const sp = await searchParams;
  const msg = typeof sp.msg === "string" ? sp.msg : null;
  const loaded = await (async () => {
    const sb = supabase();
    const [passRes, dqRes, reviewRes, mergeRes, srcRes] = await Promise.all([
      sb.from("identity_pass_summary").select("*"),
      sb.from("dq_summary").select("*").single(),
      sb.from("review_queue").select("*").order("status").order("review_id"),
      sb.from("merge_log").select("*").order("merged_at", { ascending: false }),
      Promise.all(
        ["bookings", "vet", "shop", "adoptions"].map(async (s) => {
          const { count } = await sb.from("contact_source_link").select("link_id", { count: "exact", head: true }).eq("source_name", s);
          return [s, count ?? 0] as const;
        }),
      ),
    ]);
    for (const r of [passRes, dqRes, reviewRes, mergeRes]) if (r.error) throw new Error(r.error.message);
    const passes = passRes.data ?? [];
    const total = passes.reduce((s, p) => s + Number(p.source_rows), 0);
    const dq = dqRes.data!;
    const reviews = reviewRes.data ?? [];
    const pending = reviews.filter((r) => r.status === "pending");
    const perSource = new Map<string, number>(srcRes);
    return { mergeRes, passes, total, dq, reviews, pending, perSource };
  })().catch((e: unknown) => e as Error);
  if (loaded instanceof Error) return <ErrorBox message={loaded.message} />;
  const { mergeRes, passes, total, dq, reviews, pending, perSource } = loaded;
  return (
    <div className="space-y-6">
      {msg && <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{msg}</div>}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Rows per pass (live)" className="lg:col-span-2">
          <Table head={["Pass / method", "Source rows", "Share", "Flagged"]} dense>
            {passes.map((p) => (
              <tr key={`${p.match_pass}-${p.match_method}`}>
                <Td>{METHOD_LABEL[p.match_method] ?? p.match_method}</Td>
                <Td className="tabular-nums">{num(p.source_rows)}</Td>
                <Td className="tabular-nums">{pct(Number(p.source_rows), total)}</Td>
                <Td className="tabular-nums">{num(p.flagged_rows)}</Td>
              </tr>
            ))}
            <tr className="font-semibold">
              <Td>Total source rows linked</Td>
              <Td className="tabular-nums">{num(total)}</Td>
              <Td>100%</Td>
              <Td />
            </tr>
          </Table>
        </Card>
        <Card title="Outcome">
          <dl className="space-y-2 text-sm">
            {[...perSource.entries()].map(([s, n]) => (
              <div key={s} className="flex justify-between"><dt className="text-slate-600">{SOURCE_LABEL[s]}</dt><dd className="tabular-nums">{num(n)} rows</dd></div>
            ))}
            <div className="flex justify-between border-t border-slate-100 pt-2"><dt className="text-slate-600">Real people (active contacts)</dt><dd className="font-semibold tabular-nums">{num(dq.active_contacts)}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-600">Contacts merged (dead ids kept)</dt><dd className="tabular-nums">{num(dq.contacts_merged)}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-600">Exact duplicate rows</dt><dd className="tabular-nums">{num(dq.exact_duplicate_rows)}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-600">Pending human review</dt><dd className="tabular-nums">{num(dq.pending_review_rows)}</dd></div>
          </dl>
        </Card>
      </div>

      <div id="review">
        <Card title={`Review queue: pass 4 suggestions (${pending.length} pending)`}>
          <p className="mb-3 text-sm text-slate-600">
            Same name and same city, but no email or phone in common. Some are the same person with a new phone number; some are
            two different people who share a name. Only a human can tell, so the CRM never merges these on its own.
          </p>
          <Table head={["Source row", "Became", "Might be", "Why", "Status", "Decision"]} dense>
            {reviews.map((r) => (
              <tr key={r.review_id}>
                <Td className="text-xs">{SOURCE_LABEL[r.source_name]} · <span className="font-mono">{r.source_row_id}</span></Td>
                <Td><Link className="underline" href={`/contacts/${r.contact_id}`}>#{r.contact_id}</Link></Td>
                <Td><Link className="underline" href={`/contacts/${r.candidate_contact_id}`}>#{r.candidate_contact_id}</Link></Td>
                <Td className="text-xs text-slate-600">{r.reason}</Td>
                <Td><Badge tone={r.status === "pending" ? "amber" : r.status === "merged" ? "green" : "slate"}>{r.status}</Badge></Td>
                <Td>
                  {r.status === "pending" && (
                    <form action={approveReview} className="flex flex-wrap items-center gap-1">
                      <input type="hidden" name="review_id" value={r.review_id} />
                      <input name="passcode" type="password" placeholder="passcode" className="w-20 rounded border border-slate-300 px-1 text-xs" />
                      <button className="rounded bg-emerald-600 px-2 py-1 text-xs text-white">Same person</button>
                      <button formAction={rejectReview} className="rounded border border-slate-300 px-2 py-1 text-xs">Different people</button>
                    </form>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
          <p className="mt-2 text-xs text-slate-500">Compare both contacts&apos; timelines (dogs, microchips, visit dates) before deciding.</p>
        </Card>
      </div>

      <Card title="Merge log (every merge is reversible)">
        <Table head={["When", "Survivor", "Merged id", "Pass", "Reason", ""]} dense>
          {(mergeRes.data ?? []).map((m) => (
            <tr key={m.merge_id}>
              <Td className="whitespace-nowrap text-xs">{date(m.merged_at)}</Td>
              <Td><Link className="underline" href={`/contacts/${m.survivor_id}`}>#{m.survivor_id}</Link></Td>
              <Td><Link className="underline" href={`/contacts/${m.merged_id}`}>#{m.merged_id}</Link></Td>
              <Td>{m.match_pass ?? "manual"}</Td>
              <Td className="text-xs text-slate-600">{m.reason}{m.flagged ? " · flagged" : ""}</Td>
              <Td>
                {m.undone_at ? (
                  <Badge>undone {date(m.undone_at)}</Badge>
                ) : (
                  <form action={undoMerge} className="flex gap-1">
                    <input type="hidden" name="merged_id" value={m.merged_id} />
                    <input name="passcode" type="password" placeholder="passcode" className="w-20 rounded border border-slate-300 px-1 text-xs" />
                    <button className="rounded border border-slate-300 px-2 py-1 text-xs">Undo</button>
                  </form>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
