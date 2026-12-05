/**
 * Measures the identity rule against the ground truth written by the generator.
 * Runs entirely in memory (no database): CSV -> normalise -> resolve -> compare.
 * Run: npm run evaluate
 *
 * The CRM itself never reads data/ground_truth. This script exists only to
 * check that the numbers the app reports are right.
 */
import { join } from "node:path";
import { resolveIdentities, summarize, type ContactRef } from "../lib/resolve";
import { SOURCES, toNormRow } from "../lib/sources";
import { readAllCsv, readCsv } from "./read-csv";

const input = readAllCsv();
const norm = SOURCES.flatMap((s) => input.sources[s.name].map((r) => toNormRow(s.name, r)));
const plan = resolveIdentities(norm, { linkedRowKeys: new Set(), identifiers: [], undoneMergePairs: new Set(), duplicateContentKeys: new Map() });
const sum = summarize(plan);

// final contact of each row, after pass-3 merges
const parent = new Map<ContactRef, ContactRef>();
for (const m of plan.merges) parent.set(m.loser, m.survivor);
const root = (r: ContactRef) => { while (parent.has(r)) r = parent.get(r)!; return r; };
const contactOf = new Map(plan.links.map((l) => [l.rowKey, root(l.contact)]));

const truth = readCsv(join(process.cwd(), "data", "ground_truth", "row_truth.csv"));
const personOf = new Map(truth.map((t) => [`${t.source}:${t.row_id}`, String(t.person_id)]));

// person -> set of contacts (splits), contact -> set of persons (false merges)
const contactsPerPerson = new Map<string, Set<ContactRef>>();
const personsPerContact = new Map<ContactRef, Set<string>>();
for (const [rowKey, c] of contactOf) {
  const p = personOf.get(rowKey)!;
  if (!contactsPerPerson.has(p)) contactsPerPerson.set(p, new Set());
  contactsPerPerson.get(p)!.add(c);
  if (!personsPerContact.has(c)) personsPerContact.set(c, new Set());
  personsPerContact.get(c)!.add(p);
}
const activeContacts = new Set(contactOf.values()).size;
const people = contactsPerPerson.size;
const split = [...contactsPerPerson.entries()].filter(([, s]) => s.size > 1);
const falseMerges = [...personsPerContact.entries()].filter(([, s]) => s.size > 1);

// review queue: is the suggestion right?
let reviewCorrect = 0, reviewWrong = 0;
for (const r of plan.reviews) {
  const rowPerson = personOf.get(r.rowKey);
  const candRows = plan.links.filter((l) => root(l.contact) === root(r.candidate)).map((l) => personOf.get(l.rowKey));
  if (candRows.includes(rowPerson)) reviewCorrect++; else reviewWrong++;
}

console.log(`source rows                     ${norm.length}`);
console.log(`real people (ground truth)      ${people}`);
console.log(`contacts produced (active)      ${activeContacts}`);
console.log(`\nper pass:`);
for (const [k, v] of Object.entries(sum.byMethod).sort()) console.log(`  pass ${k.padEnd(28)} ${v}`);
console.log(`  pass 3 merges                   ${sum.mergesPass3}`);
console.log(`  exact duplicate rows            ${sum.exactDuplicates}`);
console.log(`\nquality of the rule:`);
console.log(`  false merges (2 people in 1 contact)  ${falseMerges.length}   <- must be 0`);
console.log(`  people split over >1 contact          ${split.length}  (${activeContacts - people} extra contacts in total)`);
const reasons: Record<string, number> = {};
for (const [p] of split) {
  const notes = truth.filter((t) => t.person_id === p).map((t) => String(t.note)).filter(Boolean);
  const why = notes.find((n) => n.startsWith("D14")) ? "D14 vet by phone / shop by email"
    : notes.find((n) => n.startsWith("D12")) ? "D12 +tag email"
    : notes.find((n) => n.startsWith("D9")) ? "D9 changed phone (in review queue)"
    : notes.find((n) => n.startsWith("D11")) ? "D11 invalid phone (in review queue)"
    : "other";
  reasons[why] = (reasons[why] ?? 0) + 1;
}
for (const [k, v] of Object.entries(reasons)) console.log(`     ${k.padEnd(36)} ${v}`);
console.log(`  review suggestions correct / wrong    ${reviewCorrect} / ${reviewWrong}   <- the wrong ones are why pass 4 never auto-merges`);
