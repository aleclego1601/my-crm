/**
 * The ingest pipeline: raw row -> normalise -> identity rule -> person / dog / link / interaction / consent.
 * It talks to the database through the small `Db` interface, so exactly the same code runs
 * from the command line (npm run ingest), from the app ("Add a raw record") and in tests.
 *
 * Idempotent: a raw row that already has a person_source_link is never processed again.
 * Exact duplicates (a source row identical to another one in every value except its id) are linked
 * to the same person as `exact_duplicate` and do NOT create a second interaction, consent or dog.
 */
import { resolveRow, type Decision, type KnownPerson } from "./resolve";
import { RAW_COLUMNS, SOURCES, SOURCE_BY_NAME, toNormRow, type NormRow, type RawRow, type SourceName } from "./sources";
import { normalizeEmail, normalizePhone } from "./normalize";

export type Row = Record<string, unknown>;

export interface Db {
  select(table: string, columns?: string, eq?: Row): Promise<Row[]>;
  insert(table: string, row: Row): Promise<Row>;
  insertIgnore(table: string, rows: Row[], conflict: string): Promise<void>;
  update(table: string, values: Row, eq: Row): Promise<void>;
  rpc(fn: string, args: Row): Promise<void>;
}

/** Every raw value except the row id. */
export function rowSignature(source: SourceName, r: RawRow): string {
  const id = SOURCE_BY_NAME[source].idColumn;
  return source + "|" + RAW_COLUMNS[source].filter((c) => c !== id).map((c) => (r[c] ?? "").toString().trim()).join("|");
}

export async function referenceDate(db: Db): Promise<string> {
  const [s] = await db.select("crm_settings", "reference_date", { id: 1 });
  const v = s?.reference_date ?? new Date();
  return (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);
}

/** Everything the identity rule needs to know about the ACTIVE persons, built from the database. */
export async function loadKnownPersons(db: Db, ref: string): Promise<{ people: KnownPerson[]; linked: Set<string>; signatures: Map<string, string> }> {
  const persons = (await db.select("person_core", "person_id,merged_into_person_id,name_norm,email_norm,phone_norm")).filter(
    (p) => p.merged_into_person_id == null,
  );
  const byId = new Map<string, KnownPerson>();
  for (const p of persons) {
    const k: KnownPerson = { personId: String(p.person_id), emails: new Set(), phones: new Set(), names: new Set(), dogs: new Set() };
    if (p.email_norm) k.emails.add(String(p.email_norm));
    if (p.phone_norm) k.phones.add(String(p.phone_norm));
    if (p.name_norm) k.names.add(String(p.name_norm));
    byId.set(k.personId, k);
  }
  for (const d of await db.select("dog", "person_id,dog_name_norm,merged_into_dog_id")) {
    if (d.merged_into_dog_id == null) byId.get(String(d.person_id))?.dogs.add(String(d.dog_name_norm));
  }
  const links = await db.select("person_source_link", "person_id,source_name,source_row_id,review_status,match_method");
  const signatures = new Map<string, string>(); // signature of an already linked row -> its person
  const linked = new Set(links.map((l) => `${l.source_name}:${l.source_row_id}`));
  const status = new Map(links.map((l) => [`${l.source_name}:${l.source_row_id}`, l] as const));
  for (const s of SOURCES) {
    for (const r of (await db.select(s.name)) as RawRow[]) {
      const l = status.get(`${s.name}:${r[s.idColumn]}`);
      if (!l) continue;
      if (l.match_method !== "exact_duplicate") signatures.set(rowSignature(s.name, r), String(l.person_id));
      const k = byId.get(String(l.person_id));
      if (!k) continue;
      const n = toNormRow(s.name, r, ref);
      // identifiers of every linked row count; the NAME only counts once the link is trusted
      if (n.emailNorm) k.emails.add(n.emailNorm);
      if (n.phoneNorm) k.phones.add(n.phoneNorm);
      if (n.nameNorm && (l.review_status === "auto_linked" || l.review_status === "confirmed_match")) k.names.add(n.nameNorm);
    }
  }
  return { people: [...byId.values()], linked, signatures };
}

async function findOrCreateDog(db: Db, personId: string, n: NormRow): Promise<string | null> {
  if (!n.dogNameNorm) return null;
  const existing = (await db.select("dog", "dog_id,breed,merged_into_dog_id", { person_id: personId, dog_name_norm: n.dogNameNorm })).find(
    (d) => d.merged_into_dog_id == null,
  );
  if (existing) {
    if (!existing.breed && n.breed) await db.update("dog", { breed: n.breed }, { dog_id: existing.dog_id });
    return String(existing.dog_id);
  }
  const d = await db.insert("dog", { person_id: personId, original_person_id: personId, dog_name: n.dogName, dog_name_norm: n.dogNameNorm, breed: n.breed });
  return String(d.dog_id);
}

export interface IngestResult {
  personId: string;
  linkId: string;
  decision: Decision;
}

/** Resolves ONE raw row that is already stored in its source table. Updates `people` in memory. */
export async function ingestRow(db: Db, n: NormRow, people: KnownPerson[]): Promise<IngestResult> {
  const decision = resolveRow(n, people);
  let personId: string;
  let known: KnownPerson;

  if (decision.kind === "new") {
    const p = await db.insert("person_core", {
      full_name: n.fullName,
      name_norm: n.nameNorm,
      email_norm: n.emailNorm,
      phone_norm: n.phoneNorm,
      postal_code: n.postalCode,
    });
    personId = String(p.person_id);
    known = { personId, emails: new Set(), phones: new Set(), names: new Set(), dogs: new Set() };
    people.push(known);
  } else {
    personId = decision.personId;
    known = people.find((p) => p.personId === personId)!;
    // fill gaps in the golden record (never overwrite what we already have)
    const [cur] = await db.select("person_core", "full_name,name_norm,email_norm,phone_norm,postal_code", { person_id: personId });
    const patch: Row = {};
    if (decision.status === "auto_linked") {
      if (!cur.full_name && n.fullName) Object.assign(patch, { full_name: n.fullName, name_norm: n.nameNorm });
      if (!cur.email_norm && n.emailNorm) patch.email_norm = n.emailNorm;
      if (!cur.phone_norm && n.phoneNorm) patch.phone_norm = n.phoneNorm;
      if (!cur.postal_code && n.postalCode) patch.postal_code = n.postalCode;
    }
    if (Object.keys(patch).length) await db.update("person_core", patch, { person_id: personId });
  }

  const link = await db.insert("person_source_link", {
    person_id: personId,
    original_person_id: personId,
    source_name: n.source,
    source_row_id: n.rowId,
    match_method: decision.method,
    review_status: decision.status,
    candidate_person_id: decision.kind === "new" && decision.method === "probable_name_dog" ? decision.candidateId : null,
    review_note: decision.note,
  });

  const dogId = await findOrCreateDog(db, personId, n);
  if (n.interaction) {
    await db.insert("interaction", { ...n.interaction, person_id: personId, original_person_id: personId, dog_id: dogId, source_name: n.source, source_row_id: n.rowId });
  }
  if (n.consent) {
    await db.insert("consent_event", { ...n.consent, person_id: personId, original_person_id: personId, source_name: n.source, source_row_id: n.rowId });
  }

  // keep the in-memory index in step with what was written
  if (n.emailNorm) known.emails.add(n.emailNorm);
  if (n.phoneNorm) known.phones.add(n.phoneNorm);
  if (n.nameNorm && decision.status === "auto_linked") known.names.add(n.nameNorm);
  if (n.dogNameNorm) known.dogs.add(n.dogNameNorm);

  return { personId, linkId: String(link.link_id), decision };
}

/** Normalised versions of every stored raw row that has no link yet, oldest first. */
export async function pendingRows(db: Db, ref: string, linked: Set<string>): Promise<NormRow[]> {
  const out: NormRow[] = [];
  for (const s of SOURCES) {
    for (const r of (await db.select(s.name)) as RawRow[]) {
      if (!linked.has(`${s.name}:${r[s.idColumn]}`)) out.push({ ...toNormRow(s.name, r, ref), signature: rowSignature(s.name, r) });
    }
  }
  return out.sort((a, b) => (a.seenAt ?? "9999").localeCompare(b.seenAt ?? "9999") || a.rowId.localeCompare(b.rowId));
}

export interface PipelineInput {
  sources: Record<SourceName, RawRow[]>;
  dogNotes: RawRow[];
  suppressions: RawRow[];
}

export async function runPipeline(db: Db, input: PipelineInput, log: (s: string) => void = console.log) {
  // 1. raw rows go in exactly as they arrived (existing ids are left untouched)
  for (const s of SOURCES) {
    const rows = input.sources[s.name].map((r) => Object.fromEntries(RAW_COLUMNS[s.name].map((c) => [c, r[c] === "" ? null : r[c] ?? null])));
    await db.insertIgnore(s.name, rows, s.idColumn);
    log(`raw ${s.name.padEnd(22)} ${rows.length} rows in the file`);
  }

  // 2. resolve every row without a link, oldest first
  const ref = await referenceDate(db);
  const { people, linked, signatures } = await loadKnownPersons(db, ref);
  const rows = await pendingRows(db, ref, linked);
  const counts: Record<string, number> = {};
  for (const n of rows) {
    const twin = n.signature ? signatures.get(n.signature) : undefined;
    if (twin) {
      // the same row typed twice: link it (so it is accounted for) but never count it again
      await db.insert("person_source_link", {
        person_id: twin, original_person_id: twin, source_name: n.source, source_row_id: n.rowId,
        match_method: "exact_duplicate", review_status: "auto_linked",
        review_note: "Identical to another row of the same source in every value except its id: linked, not counted again.",
      });
      counts["exact_duplicate / auto_linked"] = (counts["exact_duplicate / auto_linked"] ?? 0) + 1;
      continue;
    }
    const r = await ingestRow(db, n, people);
    if (n.signature) signatures.set(n.signature, r.personId);
    const key = `${r.decision.method} / ${r.decision.status}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  log(`\nresolved ${rows.length} new raw rows (reference date ${ref}):`);
  for (const [k, v] of Object.entries(counts).sort()) log(`  ${k.padEnd(40)} ${v}`);

  // 3. dog care notes captured at reception, keyed by the booking where they were written down
  let notes = 0;
  for (const d of input.dogNotes) {
    const [i] = await db.select("interaction", "dog_id", { source_name: d.source_name, source_row_id: d.source_row_id });
    if (!i?.dog_id) continue;
    const [dog] = await db.select("dog", "size_or_age,care_notes,grooming_notes,vaccine_status", { dog_id: i.dog_id });
    const patch: Row = {};
    for (const f of ["size_or_age", "care_notes", "grooming_notes", "vaccine_status"]) if (!dog[f] && d[f]) patch[f] = d[f];
    if (Object.keys(patch).length) {
      await db.update("dog", patch, { dog_id: i.dog_id });
      notes++;
    }
  }
  log(`dog notes applied: ${notes}`);

  // 4. suppression list (unsubscribes / complaints): matched by email or phone
  const existing = await db.select("suppression", "email_norm,phone_norm,reason");
  const active = (await db.select("person_core", "person_id,email_norm,phone_norm,merged_into_person_id")).filter((p) => p.merged_into_person_id == null);
  let added = 0;
  for (const s of input.suppressions) {
    const email = normalizeEmail(s.email);
    const phone = normalizePhone(s.phone);
    if (!email && !phone) continue;
    if (existing.some((e) => e.email_norm === email && e.phone_norm === phone && e.reason === s.reason)) continue;
    const p = active.find((a) => (email && a.email_norm === email) || (phone && a.phone_norm === phone));
    await db.insert("suppression", {
      person_id: p?.person_id ?? null,
      original_person_id: p?.person_id ?? null,
      email_norm: email,
      phone_norm: phone,
      reason: s.reason,
      suppressed_at: s.suppressed_at,
    });
    added++;
  }
  log(`suppressions added: ${added}`);
}

export { SOURCE_BY_NAME };
