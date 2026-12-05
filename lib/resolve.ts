/**
 * Identity resolution: decides when two source rows are the same person.
 *
 * Pure function: it receives the normalised source rows plus what the database
 * already knows, and returns a PLAN (contacts to mint, links, merges, review
 * items). scripts/ingest.ts writes that plan to Supabase.
 *
 * The rule, in five passes, strongest signal first:
 *   1. Same normalised email                          -> same person (auto, score 1.0)
 *   2. No email, same normalised phone                -> same person (auto, score 0.95)
 *   3. Two email identities share a phone             -> merge them and FLAG (score 0.8)
 *   4. Only name + city match, nothing else in common -> own contact + REVIEW QUEUE, never merged
 *   5. Nothing matched                                -> own contact, counted
 *
 * - Rows are processed oldest first, so the id is minted when the person first appears.
 * - A row already linked in an earlier run is never reconsidered (idempotent).
 * - A row resolved by an earlier pass is never re-matched by a later pass.
 * - A merge that a human undid is never redone automatically.
 */

export type SourceName = "bookings" | "vet" | "shop" | "adoptions";
export type ContactRef = number | string; // number = existing contact_id, string = to be minted

export interface NormRow {
  source: SourceName;
  rowId: string;
  key: string; // `${source}:${rowId}`
  occurredAt: string | null;
  email: string | null;
  phone: string | null;
  nameNorm: string | null;
  displayName: string | null;
  city: string | null;
  cityNorm: string | null;
  contentKey: string; // all raw fields except the id, to detect exact duplicates
}

export interface ExistingState {
  linkedRowKeys: Set<string>;
  identifiers: { contactId: number; kind: "email" | "phone" | "name_city"; value: string }[];
  undoneMergePairs: Set<string>; // "a-b" with a < b
  duplicateContentKeys: Map<string, string>; // contentKey -> rowId already linked
}

export interface PlannedLink {
  rowKey: string;
  source: SourceName;
  rowId: string;
  contact: ContactRef; // contact at resolution time (before pass-3 merges)
  pass: 1 | 2 | 3 | 4 | 5;
  method: string;
  score: number;
  flagged: boolean;
  duplicateOf: string | null;
}

export interface PlannedMerge { survivor: ContactRef; loser: ContactRef; pass: 3; reason: string }
export interface PlannedReview { rowKey: string; source: SourceName; rowId: string; contact: ContactRef; candidate: ContactRef; reason: string; score: number }

export interface ResolutionPlan {
  newContacts: { ref: string; mintedFrom: string }[];
  links: PlannedLink[];
  merges: PlannedMerge[];
  reviews: PlannedReview[];
}

const SOURCE_ORDER: Record<SourceName, number> = { bookings: 0, adoptions: 1, vet: 2, shop: 3 };

export function resolveIdentities(rows: NormRow[], existing: ExistingState): ResolutionPlan {
  const plan: ResolutionPlan = { newContacts: [], links: [], merges: [], reviews: [] };

  // union-find so that every lookup lands on the surviving contact
  const parent = new Map<ContactRef, ContactRef>();
  const find = (r: ContactRef): ContactRef => {
    let x = r;
    while (parent.has(x) && parent.get(x) !== x) x = parent.get(x)!;
    return x;
  };
  const mintOrder = new Map<ContactRef, number>();
  let mintSeq = 0;

  const emailIdx = new Map<string, ContactRef>();
  const phoneIdx = new Map<string, Set<ContactRef>>();
  const nameCityIdx = new Map<string, Set<ContactRef>>();
  const addTo = (m: Map<string, Set<ContactRef>>, k: string, r: ContactRef) => {
    if (!m.has(k)) m.set(k, new Set());
    m.get(k)!.add(r);
  };
  const register = (r: ContactRef, row: NormRow) => {
    if (row.email && !emailIdx.has(row.email)) emailIdx.set(row.email, r);
    if (row.phone) addTo(phoneIdx, row.phone, r);
    if (row.nameNorm && row.cityNorm) addTo(nameCityIdx, `${row.nameNorm}|${row.cityNorm}`, r);
  };

  for (const id of existing.identifiers) {
    if (!mintOrder.has(id.contactId)) mintOrder.set(id.contactId, id.contactId);
    if (id.kind === "email" && !emailIdx.has(id.value)) emailIdx.set(id.value, id.contactId);
    if (id.kind === "phone") addTo(phoneIdx, id.value, id.contactId);
    if (id.kind === "name_city") addTo(nameCityIdx, id.value, id.contactId);
  }
  const existingMax = Math.max(0, ...existing.identifiers.map((i) => i.contactId));

  const mint = (row: NormRow): string => {
    const ref = `new:${plan.newContacts.length + 1}`;
    plan.newContacts.push({ ref, mintedFrom: row.key });
    mintOrder.set(ref, existingMax + 1 + mintSeq++);
    return ref;
  };

  // duplicates: identical content to a row already seen in the same source
  const seenContent = new Map(existing.duplicateContentKeys);
  const dupOf = (row: NormRow): string | null => {
    const k = `${row.source}|${row.contentKey}`;
    const prev = seenContent.get(k);
    if (prev) return prev;
    seenContent.set(k, row.rowId);
    return null;
  };

  const pending = rows
    .filter((r) => !existing.linkedRowKeys.has(r.key))
    .sort((a, b) => {
      const da = a.occurredAt ?? "9999", db = b.occurredAt ?? "9999";
      if (da !== db) return da < db ? -1 : 1;
      if (a.source !== b.source) return SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source];
      return a.rowId < b.rowId ? -1 : 1;
    });
  const dupMap = new Map<string, string | null>();
  for (const r of pending) dupMap.set(r.key, dupOf(r));

  const link = (row: NormRow, contact: ContactRef, pass: PlannedLink["pass"], method: string, score: number, flagged = false) => {
    plan.links.push({ rowKey: row.key, source: row.source, rowId: row.rowId, contact, pass, method, score, flagged, duplicateOf: dupMap.get(row.key) ?? null });
    register(contact, row);
  };

  // ---- Pass 1: exact normalised email ----
  const noEmail: NormRow[] = [];
  for (const row of pending) {
    if (!row.email) { noEmail.push(row); continue; }
    const hit = emailIdx.get(row.email);
    if (hit !== undefined) link(row, find(hit), 1, "email_exact", 1);
    else link(row, mint(row), 1, "new_contact_email", 1);
  }

  // ---- Pass 2: no email, exact normalised phone (only when it points to ONE person) ----
  const ambiguous: NormRow[] = [];
  const unmatched: NormRow[] = [];
  for (const row of noEmail) {
    if (!row.phone) { unmatched.push(row); continue; }
    const cands = new Set([...(phoneIdx.get(row.phone) ?? [])].map(find));
    if (cands.size === 1) link(row, [...cands][0], 2, "phone_exact", 0.95);
    else if (cands.size > 1) ambiguous.push(row);
    else unmatched.push(row);
  }

  // ---- Pass 3: different emails, same phone -> merge and flag ----
  for (const [phone, refs] of phoneIdx) {
    const roots = [...new Set([...refs].map(find))].sort((a, b) => mintOrder.get(a)! - mintOrder.get(b)!);
    if (roots.length < 2) continue;
    const survivor = roots[0];
    for (const loser of roots.slice(1)) {
      if (typeof survivor === "number" && typeof loser === "number") {
        const pair = survivor < loser ? `${survivor}-${loser}` : `${loser}-${survivor}`;
        if (existing.undoneMergePairs.has(pair)) continue; // a human said no
      }
      parent.set(loser, survivor);
      plan.merges.push({ survivor, loser, pass: 3, reason: `same phone ${phone}, different emails` });
    }
  }
  for (const row of ambiguous) {
    const cands = new Set([...(phoneIdx.get(row.phone!) ?? [])].map(find));
    if (cands.size === 1) link(row, [...cands][0], 3, "phone_after_merge", 0.8, true);
    else unmatched.push(row); // still ambiguous: never guess
  }

  // ---- Pass 4 and 5: everything left (processed oldest first) ----
  unmatched.sort((a, b) => ((a.occurredAt ?? "9999") < (b.occurredAt ?? "9999") ? -1 : 1));
  for (const row of unmatched) {
    // a phone-only person seen for the 2nd time joins the contact minted by their 1st row
    if (row.phone) {
      const cands = new Set([...(phoneIdx.get(row.phone) ?? [])].map(find));
      if (cands.size === 1) { link(row, [...cands][0], 2, "phone_exact", 0.95); continue; }
    }
    const nc = row.nameNorm && row.cityNorm ? `${row.nameNorm}|${row.cityNorm}` : null;
    const candidates = nc ? [...new Set([...(nameCityIdx.get(nc) ?? [])].map(find))] : [];
    const own = mint(row);
    if (candidates.length > 0) {
      link(row, own, 4, "new_contact_review", 0.5, true);
      for (const cand of candidates.slice(0, 3)) {
        plan.reviews.push({ rowKey: row.key, source: row.source, rowId: row.rowId, contact: own, candidate: cand, reason: `same name "${row.nameNorm}" and city "${row.cityNorm}", no email or phone in common`, score: 0.5 });
      }
    } else {
      link(row, own, 5, "new_contact", 0);
    }
  }

  return plan;
}

/** Counts per pass, for the console and the README. */
export function summarize(plan: ResolutionPlan) {
  const byMethod: Record<string, number> = {};
  for (const l of plan.links) byMethod[`${l.pass} ${l.method}`] = (byMethod[`${l.pass} ${l.method}`] ?? 0) + 1;
  return {
    rowsResolved: plan.links.length,
    contactsMinted: plan.newContacts.length,
    mergesPass3: plan.merges.length,
    reviewItems: plan.reviews.length,
    exactDuplicates: plan.links.filter((l) => l.duplicateOf).length,
    byMethod,
  };
}
