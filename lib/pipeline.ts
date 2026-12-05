/**
 * The ingest pipeline: load raw CSV rows -> normalise -> resolve identities -> write the CRM.
 * It talks to the database through the small `Db` interface, so the same code runs
 * against Supabase (scripts/ingest.ts) and against a local test database.
 *
 * Idempotent: a source row that already has a link is never processed again,
 * so running it twice creates nothing the second time.
 */
import { resolveIdentities, summarize, type ContactRef, type NormRow, type SourceName } from "./resolve";
import { SOURCES, toConsents, toInteraction, toNormRow, type RawRow } from "./sources";
import { splitName } from "./normalize";

export interface Db {
  selectAll(table: string, columns: string): Promise<Record<string, unknown>[]>;
  insertIgnore(table: string, rows: Record<string, unknown>[], conflict: string): Promise<void>;
  upsert(table: string, rows: Record<string, unknown>[], conflict: string): Promise<void>;
  insertReturningIds(table: string, rows: Record<string, unknown>[], idColumn: string): Promise<number[]>;
  insert(table: string, rows: Record<string, unknown>[]): Promise<void>;
  rpc(fn: string, args: Record<string, unknown>): Promise<void>;
}

export interface CsvInput {
  sources: Record<SourceName, RawRow[]>;
  shelterDogs: RawRow[];
}

const chunk = <T,>(arr: T[], n = 500): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};

export async function runPipeline(db: Db, input: CsvInput, log: (s: string) => void = console.log) {
  // ---------- 1. Load raw rows exactly as they arrived ----------
  for (const s of SOURCES) {
    const rows = input.sources[s.name];
    for (const part of chunk(rows)) await db.insertIgnore(s.table, part, s.idColumn);
    log(`loaded ${rows.length} rows into ${s.table} (existing rows are left untouched)`);
  }
  const dogs = input.shelterDogs.map((d) => ({ ...d, age_years: d.age_years ? Number(d.age_years) : null }));
  if (dogs.length) await db.upsert("shelter_dog", dogs, "shelter_dog_id");

  // ---------- 2. Read back what the database holds ----------
  const raw: Record<SourceName, RawRow[]> = { bookings: [], vet: [], shop: [], adoptions: [] };
  const norm: NormRow[] = [];
  for (const s of SOURCES) {
    raw[s.name] = (await db.selectAll(s.table, "*")) as RawRow[];
    for (const r of raw[s.name]) norm.push(toNormRow(s.name, r));
  }
  const rawByKey = new Map<string, RawRow>();
  for (const s of SOURCES) for (const r of raw[s.name]) rawByKey.set(`${s.name}:${r[s.idColumn]}`, r);

  // nulls per field: these are findings, not failures
  const nulls: Record<string, number> = {};
  for (const n of norm) {
    for (const f of ["email", "phone", "nameNorm", "occurredAt"] as const) {
      const applicable =
        !(f === "email" && n.source === "vet") &&
        !(f === "phone" && n.source === "shop") &&
        !(f === "nameNorm" && n.source === "shop");
      if (applicable && n[f] === null) nulls[`${n.source}.${f}`] = (nulls[`${n.source}.${f}`] ?? 0) + 1;
    }
  }
  log("\nvalues that normalised to null (unusable, NOT guessed):");
  for (const [k, v] of Object.entries(nulls).sort()) log(`  ${k.padEnd(22)} ${v}`);

  const links = await db.selectAll("contact_source_link", "source_name,source_row_id,contact_id,duplicate_of_row_id");
  const contacts = await db.selectAll("contact", "contact_id,merged_into");
  const active = new Set(contacts.filter((c) => c.merged_into == null).map((c) => Number(c.contact_id)));
  const identifiers = (await db.selectAll("contact_identifier", "contact_id,kind,value_norm"))
    .filter((i) => active.has(Number(i.contact_id)))
    .map((i) => ({ contactId: Number(i.contact_id), kind: i.kind as "email" | "phone" | "name_city", value: String(i.value_norm) }));
  const undone = (await db.selectAll("merge_log", "survivor_id,merged_id,undone_at")).filter((m) => m.undone_at != null);
  const undoneMergePairs = new Set(undone.map((m) => {
    const a = Number(m.survivor_id), b = Number(m.merged_id);
    return a < b ? `${a}-${b}` : `${b}-${a}`;
  }));
  const linkedRowKeys = new Set(links.map((l) => `${l.source_name}:${l.source_row_id}`));
  const duplicateContentKeys = new Map<string, string>();
  for (const n of norm) {
    if (linkedRowKeys.has(n.key)) {
      const k = `${n.source}|${n.contentKey}`;
      if (!duplicateContentKeys.has(k)) duplicateContentKeys.set(k, n.rowId);
    }
  }

  // ---------- 3. Resolve ----------
  const plan = resolveIdentities(norm, { linkedRowKeys, identifiers, undoneMergePairs, duplicateContentKeys });
  const sum = summarize(plan);
  if (plan.links.length === 0) {
    log("\nnothing new to resolve: every source row already has a link (idempotent run).");
    return sum;
  }

  // ---------- 4. Mint contacts (golden record built from all their rows) ----------
  const normByKey = new Map(norm.map((n) => [n.key, n]));
  const rowsByRef = new Map<ContactRef, NormRow[]>();
  for (const l of plan.links) {
    if (!rowsByRef.has(l.contact)) rowsByRef.set(l.contact, []);
    rowsByRef.get(l.contact)!.push(normByKey.get(l.rowKey)!);
  }
  const NAME_TRUST: Record<SourceName, number> = { bookings: 3, adoptions: 2, vet: 1, shop: 0 };
  const newest = (a: NormRow, b: NormRow) => ((b.occurredAt ?? "") > (a.occurredAt ?? "") ? 1 : -1);
  const golden = (ref: ContactRef) => {
    const rows = rowsByRef.get(ref) ?? [];
    const named = rows.filter((r) => r.displayName).sort((a, b) => NAME_TRUST[b.source] - NAME_TRUST[a.source] || newest(a, b));
    const byDate = [...rows].sort(newest);
    const minted = plan.newContacts.find((c) => c.ref === ref);
    const mintRow = minted ? normByKey.get(minted.mintedFrom) : undefined;
    const { first, last } = splitName(named[0]?.displayName ?? null);
    return {
      first_name: first,
      last_name: last,
      email_norm: mintRow?.email ?? rows.find((r) => r.email)?.email ?? null,
      phone_norm: byDate.find((r) => r.phone)?.phone ?? null,
      city: byDate.find((r) => r.city)?.city ?? null,
    };
  };
  const idOf = new Map<ContactRef, number>();
  for (const part of chunk(plan.newContacts)) {
    const ids = await db.insertReturningIds("contact", part.map((c) => golden(c.ref)), "contact_id");
    part.forEach((c, i) => idOf.set(c.ref, ids[i]));
  }
  const id = (r: ContactRef) => (typeof r === "number" ? r : idOf.get(r)!);

  // ---------- 5. Links, identifiers, interactions, consent ----------
  const linkRows = plan.links.map((l) => ({
    contact_id: id(l.contact), original_contact_id: id(l.contact), source_name: l.source, source_row_id: l.rowId,
    match_pass: l.pass, match_method: l.method, match_score: l.score, flagged: l.flagged, duplicate_of_row_id: l.duplicateOf,
  }));
  for (const part of chunk(linkRows)) await db.insert("contact_source_link", part);

  const identRows: Record<string, unknown>[] = [];
  const interRows: Record<string, unknown>[] = [];
  const consentRows: Record<string, unknown>[] = [];
  let noDate = 0;
  for (const l of plan.links) {
    const n = normByKey.get(l.rowKey)!;
    const cid = id(l.contact);
    const base = { contact_id: cid, source_name: l.source, source_row_id: l.rowId };
    if (n.email) identRows.push({ ...base, kind: "email", value_norm: n.email });
    if (n.phone) identRows.push({ ...base, kind: "phone", value_norm: n.phone });
    if (n.nameNorm && n.cityNorm) identRows.push({ ...base, kind: "name_city", value_norm: `${n.nameNorm}|${n.cityNorm}` });
    const r = rawByKey.get(l.rowKey)!;
    if (l.duplicateOf) continue; // exact duplicate: the person is resolved, the event is not counted twice
    const inter = toInteraction(l.source, r);
    if (!inter) { noDate++; continue; }
    interRows.push({ ...base, ...inter });
    for (const c of toConsents(l.source, r)) consentRows.push({ ...base, ...c });
  }
  for (const part of chunk(identRows)) await db.insert("contact_identifier", part);
  for (const part of chunk(interRows)) await db.insert("interaction", part);
  for (const part of chunk(consentRows)) await db.insert("consent_record", part);

  // ---------- 6. Pass 3 merges (dead ids stay, pointing at the survivor) ----------
  for (const m of plan.merges) {
    await db.rpc("merge_contacts", { p_survivor: id(m.survivor), p_loser: id(m.loser), p_pass: 3, p_reason: m.reason, p_flagged: true });
  }

  // ---------- 7. Pass 4 review queue (never merged automatically) ----------
  // a candidate may have been merged in pass 3: point at its survivor
  const parentOf = new Map<number, number>();
  for (const m of plan.merges) parentOf.set(id(m.loser), id(m.survivor));
  const root = (x: number) => { while (parentOf.has(x)) x = parentOf.get(x)!; return x; };
  const reviewRows = plan.reviews.map((r) => ({
    source_name: r.source, source_row_id: r.rowId, contact_id: id(r.contact), candidate_contact_id: root(id(r.candidate)),
    reason: r.reason, score: r.score,
  }));
  if (reviewRows.length) await db.insertIgnore("review_queue", reviewRows, "source_name,source_row_id,candidate_contact_id");

  log(`\nresolution of ${sum.rowsResolved} new source rows:`);
  for (const [k, v] of Object.entries(sum.byMethod).sort()) log(`  pass ${k.padEnd(28)} ${v}`);
  log(`  contacts minted                 ${sum.contactsMinted}`);
  log(`  pass 3 merges (flagged)         ${sum.mergesPass3}`);
  log(`  pass 4 review suggestions       ${sum.reviewItems}`);
  log(`  exact duplicate rows (no event) ${sum.exactDuplicates}`);
  log(`  rows with no usable date        ${noDate}`);
  log(`  active contacts after this run  ${sum.contactsMinted - sum.mergesPass3 + active.size}`);
  return sum;
}
