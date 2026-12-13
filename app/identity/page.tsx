import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { supabase } from "@/lib/supabase/server";
import { loadDogs, loadInteractions, loadLinks, loadPersons, loadRaw } from "@/lib/data";
import { RAW_COLUMNS, SOURCES, SOURCE_BY_NAME, type SourceName } from "@/lib/sources";
import type { Dog, Link as SourceLink, Person } from "@/lib/types";
import { Badge, Button, Card, ErrorBox, Flash, Loading, MethodBadge, PageHeader, ReachBadge, ReviewBadge, Table, Td } from "@/components/ui";
import { dateTime, eur, num, SOURCE_LABEL } from "@/lib/format";
import { confirmLink, mergePersons, reopenLink, separateLink, undoMerge } from "../actions";

export default function IdentityPage(props: PageProps<"/identity">) {
  return (
    <>
      <PageHeader
        title="Identity & Sources"
        subtitle="How raw rows from three systems become one person_id, with every decision recorded in person_source_link."
      />
      <IdentityRule />
      <Suspense fallback={<Loading />}>
        <IdentityData searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

function IdentityRule() {
  return (
    <Card title="The identity resolution rule" className="mb-6">
      <div className="grid gap-4 text-sm text-slate-700 lg:grid-cols-5">
        <div className="lg:col-span-5">
          <strong>0 · Normalise first (the raw row is never changed).</strong> <code>email_norm</code>: lower case, no spaces, must look like an email, else NULL.{" "}
          <code>phone_norm</code>: digits only with one prefix, <code>+34XXXXXXXXX</code> (accepts 0034, +34, spaces, dashes, dots), else NULL.{" "}
          <code>name_norm</code> and <code>dog_name_norm</code>: lower case, no accents, single spaces, no titles (Sr., Sra., Srta., Dr., Don, Doña).
          <br />
          <strong>Exact duplicate rows</strong> (every column identical except the row id, e.g. the same booking exported twice) are linked as{" "}
          <code>exact_duplicate</code> to the person of the first copy and not counted again: no second visit, no double spend.
        </div>
        <Step n="1" title="Exact match" method="exact_email · exact_phone" status="auto_linked">
          If <code>email_norm</code> (not null) belongs to an active person, link to that person_id. Otherwise, if <code>phone_norm</code> (not null) does, link by phone.
        </Step>
        <Step n="2" title="Probable match" method="probable_name_dog" status="needs_review">
          No email/phone match, but <code>name_norm</code> + <code>dog_name_norm</code> match an existing person and dog. A new person_id is created and put in review: common names make this unsafe to merge automatically.
        </Step>
        <Step n="3" title="Crossed data check" method="cross_check_review" status="needs_review">
          The email or phone matches, but the holder&apos;s first name is clearly different (a partner or relative using the same phone). Linked provisionally and sent to review: confirm, or separate into its own person.
        </Step>
        <Step n="4" title="New person" method="new_person" status="auto_linked">
          Nothing matches: the CRM mints a new <code>person_id</code> (P-001…). It never changes and is never an email, phone, dog name or source id.
        </Step>
        <div className="rounded bg-slate-50 p-3 text-xs">
          <strong>Merging never deletes.</strong> The losing person_id stays with <code>merged_into_person_id</code> = survivor. Rows, dogs and consent move to the survivor and can be moved back with Undo.
        </div>
      </div>
    </Card>
  );
}

function Step({ n, title, method, status, children }: { n: string; title: string; method: string; status: string; children: React.ReactNode }) {
  return (
    <div className="rounded border border-slate-200 p-3">
      <div className="text-xs font-semibold uppercase text-slate-500">Step {n}</div>
      <div className="font-semibold">{title}</div>
      <div className="mt-1 flex flex-wrap gap-1"><Badge tone="blue">{method}</Badge><Badge>{status}</Badge></div>
      <p className="mt-2 text-xs leading-5">{children}</p>
    </div>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
type Raw = Record<string, string | null>;
type MergeLog = { merge_id: number; survivor_id: string; merged_id: string; reason: string; merged_at: string; undone_at: string | null };

async function IdentityData({ searchParams }: { searchParams: PageProps<"/identity">["searchParams"] }) {
  await connection();
  const sp = await searchParams;
  const source = (SOURCES.find((s) => s.name === one(sp.source))?.name ?? "source_grooming") as SourceName;
  const loaded = await (async () => {
    const [persons, links, dogs, interactions] = await Promise.all([loadPersons(), loadLinks(), loadDogs(), loadInteractions()]);
    const raws = Object.fromEntries(await Promise.all(SOURCES.map(async (s) => [s.name, await loadRaw(s.name, s.idColumn)] as const))) as Record<SourceName, Raw[]>;
    const { data: merges, error } = await supabase().from("merge_log").select("*").order("merged_at", { ascending: false });
    if (error) throw new Error(error.message);
    return { persons, links, dogs, interactions, raws, merges: (merges ?? []) as MergeLog[] };
  })().catch((e: unknown) => e as Error);
  if (loaded instanceof Error) return <ErrorBox message={loaded.message} />;
  const { persons, links, dogs, interactions, raws, merges } = loaded;
  const dogOfRow = new Map(interactions.map((i) => [`${i.source_name}:${i.source_row_id}`, i.dog_id] as const));

  const personBy = new Map(persons.map((p) => [p.person_id, p]));
  const rawOf = (l: SourceLink) => raws[l.source_name as SourceName]?.find((r) => r[SOURCE_BY_NAME[l.source_name as SourceName].idColumn] === l.source_row_id) ?? {};
  const linkOf = new Map(links.map((l) => [`${l.source_name}:${l.source_row_id}`, l]));
  const methods = ["exact_email", "exact_phone", "probable_name_dog", "cross_check_review", "new_person", "exact_duplicate"];
  const totalRaw = SOURCES.reduce((s, x) => s + raws[x.name].length, 0);
  const queue = links.filter((l) => l.review_status === "needs_review");
  const activeCount = persons.filter((p) => !p.merged_into_person_id).length;
  const decided = links.filter((l) => l.review_status === "confirmed_match" || l.review_status === "separated_cross_data");

  return (
    <>
      <Flash msg={sp.msg} />
      <Card title="Where the raw rows went">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {methods.map((m) => {
            const n = links.filter((l) => l.match_method === m).length;
            return (
              <div key={m} className={`rounded p-3 ${m === "new_person" ? "bg-sky-50" : "bg-slate-50"}`}>
                <div className="font-mono text-xs text-slate-500">{m}</div>
                <div className="text-2xl font-semibold tabular-nums">{n}</div>
                <div className="text-xs text-slate-500">{Math.round((100 * n) / Math.max(1, totalRaw))}% of {totalRaw} raw rows</div>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-sm text-slate-600">
          <strong>Size of the identity problem:</strong> {totalRaw} raw rows resolve to {activeCount} active persons. Counting rows as customers would
          overstate the customer base {(totalRaw / Math.max(1, activeCount)).toFixed(1)}×. {links.filter((l) => l.match_method === "new_person").length} rows
          fell to step 4 (new_person) and minted a person_id.
        </p>
      </Card>

      <Card title={`Review queue (${queue.length})`} className="mt-6">
        <div id="review" />
        {!queue.length && <p className="text-sm text-slate-500">Nothing waiting. Add a raw row with an existing phone and another name to create one.</p>}
        <div className="space-y-4">
          {queue.map((l) => (
            <ReviewCase key={l.link_id} link={l} raw={rawOf(l)} dogId={dogOfRow.get(`${l.source_name}:${l.source_row_id}`) ?? null} person={personBy.get(l.person_id)} candidate={l.candidate_person_id ? personBy.get(l.candidate_person_id) : undefined} dogs={dogs} />
          ))}
        </div>
        {decided.length > 0 && (
          <>
            <h3 className="mt-6 text-sm font-semibold text-slate-700">Decided reviews</h3>
            <Table head={["link_id", "Row", "Method", "Decision", "Now on", "Decided", ""]} dense>
              {decided.map((l) => (
                <tr key={l.link_id}>
                  <Td className="font-mono text-xs">{l.link_id}</Td>
                  <Td>{SOURCE_LABEL[l.source_name]} <span className="font-mono text-xs">{l.source_row_id}</span></Td>
                  <Td><MethodBadge method={l.match_method} /></Td>
                  <Td><ReviewBadge status={l.review_status} /></Td>
                  <Td><Link href={`/contacts/${l.person_id}`} className="link font-mono">{l.person_id}</Link></Td>
                  <Td className="text-xs">{dateTime(l.decided_at)}</Td>
                  <Td>
                    <form action={reopenLink} className="flex gap-1">
                      <input type="hidden" name="link_id" value={l.link_id} />
                      <Button tone="secondary">Undo</Button>
                    </form>
                  </Td>
                </tr>
              ))}
            </Table>
          </>
        )}
      </Card>

      <MergeTool persons={persons} a={one(sp.a).toUpperCase()} b={one(sp.b).toUpperCase()} dogs={dogs} merges={merges} />

      <Card title={`person_source_link (${links.length})`} className="mt-6">
        <details>
          <summary className="cursor-pointer text-sm text-slate-600">Show every link</summary>
          <Table head={["link_id", "person_id", "dog_id", "source_name", "source_row_id", "match_method", "review_status", "resolved_at", "note"]} dense>
            {links.map((l) => (
              <tr key={l.link_id}>
                <Td className="font-mono text-xs">{l.link_id}</Td>
                <Td><Link href={`/contacts/${l.person_id}`} className="link font-mono">{l.person_id}</Link></Td>
                <Td className="font-mono text-xs">{dogOfRow.get(`${l.source_name}:${l.source_row_id}`) ?? "—"}</Td>
                <Td className="text-xs">{l.source_name}</Td>
                <Td className="font-mono text-xs">{l.source_row_id}</Td>
                <Td><MethodBadge method={l.match_method} /></Td>
                <Td><ReviewBadge status={l.review_status} /></Td>
                <Td className="whitespace-nowrap text-xs">{dateTime(l.resolved_at)}</Td>
                <Td className="text-xs text-slate-500">{l.review_note}</Td>
              </tr>
            ))}
          </Table>
        </details>
      </Card>

      <Card title="Raw sources, exactly as they arrived" className="mt-6">
        <div id="raw" />
        <div className="mb-3 flex flex-wrap gap-2">
          {SOURCES.map((s) => (
            <Link key={s.name} href={`/identity?source=${s.name}#raw`} className={`rounded-md px-3 py-1.5 text-sm font-medium ${s.name === source ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700"}`}>
              {s.name} ({raws[s.name].length})
            </Link>
          ))}
        </div>
        <Table head={[...RAW_COLUMNS[source], "→ person_id", "→ dog_id"]} dense>
          {raws[source].map((r) => {
            const id = r[SOURCE_BY_NAME[source].idColumn]!;
            const l = linkOf.get(`${source}:${id}`);
            return (
              <tr key={id}>
                {RAW_COLUMNS[source].map((c) => (
                  <Td key={c} className="whitespace-pre font-mono text-xs">{r[c] == null ? <span className="text-slate-300">∅</span> : `"${r[c]}"`}</Td>
                ))}
                <Td>{l ? <Link href={`/contacts/${l.person_id}`} className="link font-mono text-xs">{l.person_id}</Link> : <Badge tone="red">unlinked</Badge>}</Td>
                <Td className="font-mono text-xs">{dogOfRow.get(`${source}:${id}`) ?? "—"}</Td>
              </tr>
            );
          })}
        </Table>
        <p className="mt-2 text-xs text-slate-500">Quotes show the exact value, including stray spaces. ∅ = empty. Add rows from Contacts &amp; Dogs → &quot;Add a raw record&quot;.</p>
      </Card>
    </>
  );
}

function PersonMini({ p, dogs, label }: { p?: Person; dogs: Dog[]; label: string }) {
  if (!p) return <div className="text-sm text-slate-500">{label}: —</div>;
  const own = dogs.filter((d) => d.person_id === p.person_id && !d.merged_into_dog_id).map((d) => `${d.dog_name} (${d.dog_id})`);
  return (
    <div className="rounded bg-slate-50 p-3 text-sm">
      <div className="text-xs font-semibold uppercase text-slate-500">{label}</div>
      <Link href={`/contacts/${p.person_id}`} className="link font-mono">{p.person_id}</Link> · {p.full_name}
      <div className="font-mono text-xs text-slate-600">{p.email_norm ?? "∅"} · {p.phone_norm ?? "∅"}</div>
      <div className="text-xs text-slate-600">Dogs: {own.join(", ") || "—"} · {p.total_visits} visits · {eur(p.total_spend_eur)}</div>
    </div>
  );
}

function ReviewCase({ link: l, raw, dogId, person, candidate, dogs }: { link: SourceLink; raw: Raw; dogId: string | null; person?: Person; candidate?: Person; dogs: Dog[] }) {
  const def = SOURCE_BY_NAME[l.source_name as SourceName];
  const cross = l.match_method === "cross_check_review";
  return (
    <div className="rounded-lg border border-amber-200 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <MethodBadge method={l.match_method} />
        <ReviewBadge status={l.review_status} />
        <span className="font-mono text-xs text-slate-500">{l.link_id} · {l.source_name} {l.source_row_id}</span>
      </div>
      <p className="mt-2 text-sm text-slate-700">{l.review_note}</p>
      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <div className="rounded border border-slate-200 p-3 font-mono text-xs">
          <div className="mb-1 font-sans text-xs font-semibold uppercase text-slate-500">Raw row as it arrived</div>
          {[def.nameColumn, "email", "phone", "dog_name", "breed"].map((c) => <div key={c}>{c}: {raw[c] ? `"${raw[c]}"` : "∅"}</div>)}
          <div className="mt-1 text-slate-500">→ linked dog_id: {dogId ?? "—"}</div>
        </div>
        <PersonMini p={person} dogs={dogs} label={cross ? "Linked provisionally to" : "New person created for the row"} />
        {cross ? (
          <div className="text-xs text-slate-600">
            <strong>Confirm</strong> if it is the same customer record (e.g. a household that shares one account).<br />
            <strong>Separate</strong> creates a new person_id for the row and moves its interaction, dog and consent there.
          </div>
        ) : (
          <PersonMini p={candidate} dogs={dogs} label="Probably the same as" />
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <form action={confirmLink} className="flex gap-2">
          <input type="hidden" name="link_id" value={l.link_id} />
          <Button>{cross ? "Confirm link" : `Confirm: merge into ${l.candidate_person_id}`}</Button>
        </form>
        <form action={separateLink} className="flex gap-2">
          <input type="hidden" name="link_id" value={l.link_id} />
          <Button tone="secondary">{cross ? "Separate crossed data" : "Different people: keep apart"}</Button>
        </form>
        {!cross && l.candidate_person_id && (
          <Link href={`/identity?a=${l.candidate_person_id}&b=${l.person_id}#merge`} className="self-center text-sm link">Simulate the merge</Link>
        )}
      </div>
    </div>
  );
}

function MergeTool({ persons, a, b, dogs, merges }: { persons: Person[]; a: string; b: string; dogs: Dog[]; merges: MergeLog[] }) {
  const active = persons.filter((p) => !p.merged_into_person_id);
  const A = active.find((p) => p.person_id === a);
  const B = active.find((p) => p.person_id === b);
  let preview: React.ReactNode = null;
  if (a && b) {
    if (!A || !B || a === b) {
      preview = <p className="mt-3 text-sm text-rose-700">Choose two different active persons.</p>;
    } else {
      const latest = [A, B].sort((x, y) => (y.consent_updated_at ?? "").localeCompare(x.consent_updated_at ?? ""))[0];
      const email = A.email_norm ?? B.email_norm;
      const phone = A.phone_norm ?? B.phone_norm;
      const suppressed = A.suppressed_flag || B.suppressed_flag;
      const addressOk = latest.consent_channel === "email" ? !!email : latest.consent_channel === "whatsapp_sms" ? !!phone : latest.consent_channel === "social_ads" ? !!(email || phone) : false;
      const recency = [A.recency_days, B.recency_days].filter((x): x is number => x != null);
      const dogNames = [...new Set(dogs.filter((d) => [a, b].includes(d.person_id) && !d.merged_into_dog_id).map((d) => d.dog_name_norm))];
      const rows: [string, React.ReactNode, React.ReactNode, React.ReactNode][] = [
        ["full_name", A.full_name, B.full_name, A.full_name ?? B.full_name],
        ["email_norm", A.email_norm, B.email_norm, email],
        ["phone_norm", A.phone_norm, B.phone_norm, phone],
        ["dogs", A.dogs_count, B.dogs_count, `${dogNames.length} (${dogNames.join(", ")}) — same-name dogs become one`],
        ["grooming_count", A.grooming_count, B.grooming_count, A.grooming_count + B.grooming_count],
        ["daycare_count", A.daycare_count, B.daycare_count, A.daycare_count + B.daycare_count],
        ["total_visits", A.total_visits, B.total_visits, A.total_visits + B.total_visits],
        ["total_spend_eur", eur(A.total_spend_eur), eur(B.total_spend_eur), eur(A.total_spend_eur + B.total_spend_eur)],
        ["recency_days", A.recency_days ?? "—", B.recency_days ?? "—", recency.length ? Math.min(...recency) : "—"],
        ["consent", `${A.consent_marketing} / ${A.consent_channel}`, `${B.consent_marketing} / ${B.consent_channel}`, `${latest.consent_marketing} / ${latest.consent_channel} (latest answer wins)`],
        ["is_reachable", <ReachBadge key="a" reachable={A.is_reachable} />, <ReachBadge key="b" reachable={B.is_reachable} />, <ReachBadge key="c" reachable={latest.consent_marketing && !suppressed && addressOk} />],
      ];
      preview = (
        <div className="mt-4">
          <Table head={["Field", `${a} (survives)`, `${b} (merged)`, "Result after merge"]} dense>
            {rows.map(([k, x, y, z]) => (
              <tr key={k}><Td className="font-mono text-xs">{k}</Td><Td>{x ?? "∅"}</Td><Td>{y ?? "∅"}</Td><Td className="font-medium">{z ?? "∅"}</Td></tr>
            ))}
          </Table>
          <form action={mergePersons} className="mt-3 flex flex-wrap items-center gap-2">
            <input type="hidden" name="survivor" value={a} />
            <input type="hidden" name="loser" value={b} />
            <input name="reason" placeholder="Reason (e.g. same customer, confirmed by phone)" className="input w-80" />
            <Button>Merge {b} into {a}</Button>
          </form>
        </div>
      );
    }
  }
  return (
    <Card title="Merge two persons (simulate first)" className="mt-6">
      <div id="merge" />
      <form method="get" action="/identity#merge" className="flex flex-wrap items-end gap-2">
        <label><span className="label">Survivor</span>
          <select name="a" defaultValue={a} className="input">{active.map((p) => <option key={p.person_id} value={p.person_id}>{p.person_id} · {p.full_name}</option>)}</select></label>
        <label><span className="label">Merged into the survivor</span>
          <select name="b" defaultValue={b} className="input">{active.map((p) => <option key={p.person_id} value={p.person_id}>{p.person_id} · {p.full_name}</option>)}</select></label>
        <Button tone="secondary">Simulate</Button>
      </form>
      {preview}
      <h3 className="mt-6 text-sm font-semibold text-slate-700">Merge log</h3>
      {!merges.length && <p className="text-sm text-slate-500">No merges yet.</p>}
      {merges.length > 0 && (
        <Table head={["When", "Survivor", "Merged id", "Reason", "State", ""]} dense>
          {merges.map((m) => (
            <tr key={m.merge_id}>
              <Td className="whitespace-nowrap text-xs">{dateTime(m.merged_at)}</Td>
              <Td><Link href={`/contacts/${m.survivor_id}`} className="link font-mono">{m.survivor_id}</Link></Td>
              <Td><Link href={`/contacts/${m.merged_id}`} className="link font-mono">{m.merged_id}</Link></Td>
              <Td className="text-xs">{m.reason}</Td>
              <Td>{m.undone_at ? <Badge>undone {dateTime(m.undone_at)}</Badge> : <Badge tone="green">active</Badge>}</Td>
              <Td>
                {!m.undone_at && (
                  <form action={undoMerge} className="flex gap-1">
                    <input type="hidden" name="merged_id" value={m.merged_id} />
                    <Button tone="secondary">Undo</Button>
                  </form>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      )}
      <p className="mt-2 text-xs text-slate-500">{num(persons.filter((p) => p.merged_into_person_id).length)} person_ids are currently merged and kept as pointers.</p>
    </Card>
  );
}
