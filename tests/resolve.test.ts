/** The identity rule, one test per step. Run: npm test */
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveRow, type KnownPerson } from "../lib/resolve";
import { toNormRow } from "../lib/sources";

const REF = "2026-12-12";
const person = (id: string, o: { emails?: string[]; phones?: string[]; names?: string[]; dogs?: string[] }): KnownPerson => ({
  personId: id,
  emails: new Set(o.emails ?? []),
  phones: new Set(o.phones ?? []),
  names: new Set(o.names ?? []),
  dogs: new Set(o.dogs ?? []),
});
const lucia = person("P-001", { emails: ["lucia.romero@example.com"], phones: ["+34612345101"], names: ["lucia romero"], dogs: ["bruno"] });
const javier = person("P-002", { phones: ["+34622111202"], names: ["javier moreno"], dogs: ["rocky"] });
const marta = person("P-003", { emails: ["marta.gil@example.com"], names: ["marta gil"], dogs: ["lola"] });
const people = [lucia, javier, marta];

const groom = (o: Record<string, string>) =>
  toNormRow("source_grooming", { raw_grooming_id: "G-9", appointment_at: "2026-12-01 10:00", requested_at: "2026-11-20 10:00", ...o }, REF);

test("step 1: exact_email, whatever the formatting", () => {
  const d = resolveRow(groom({ client_name: "LUCIA ROMERO", email: " Lucia.Romero@EXAMPLE.com " }), people);
  assert.deepEqual([d.kind, d.method, d.status, d.kind === "link" && d.personId], ["link", "exact_email", "auto_linked", "P-001"]);
});

test("step 1: exact_phone when there is no email", () => {
  const d = resolveRow(groom({ client_name: "Sr. Javier Moreno", phone: "0034 622-111-202" }), people);
  assert.deepEqual([d.method, d.status, d.kind === "link" && d.personId], ["exact_phone", "auto_linked", "P-002"]);
});

test("step 1: a new dog for the same owner is still an exact match", () => {
  const d = resolveRow(groom({ client_name: "Lucía Romero", email: "lucia.romero@example.com", dog_name: "Nala" }), people);
  assert.equal(d.method, "exact_email");
});

test("step 3: shared phone, different holder -> cross_check_review, linked provisionally", () => {
  const d = resolveRow(groom({ client_name: "Ana Moreno", phone: "622111202", dog_name: "Kira" }), people);
  assert.deepEqual([d.method, d.status, d.kind === "link" && d.personId], ["cross_check_review", "needs_review", "P-002"]);
});

test("step 3: once separated, the partner's own record wins the phone match", () => {
  const ana = person("P-009", { phones: ["+34622111202"], names: ["ana moreno"], dogs: ["kira"] });
  const d = resolveRow(groom({ client_name: "Ana Moreno", phone: "622 111 202", dog_name: "Kira" }), [...people, ana]);
  assert.deepEqual([d.method, d.kind === "link" && d.personId], ["exact_phone", "P-009"]);
});

test("step 2: same name + same dog, new email and phone -> probable_name_dog, never merged automatically", () => {
  const d = resolveRow(groom({ client_name: "Marta Gil", email: "marta.gil.home@example.com", phone: "699123707", dog_name: "Lola" }), people);
  assert.deepEqual([d.kind, d.method, d.status, d.kind === "new" && d.method === "probable_name_dog" && d.candidateId], ["new", "probable_name_dog", "needs_review", "P-003"]);
});

test("step 2 needs BOTH name and dog: same name with another dog is a new person", () => {
  const d = resolveRow(groom({ client_name: "Marta Gil", email: "other@example.com", dog_name: "Toby" }), people);
  assert.equal(d.method, "new_person");
});

test("step 4: nothing matches -> new_person", () => {
  const d = resolveRow(groom({ client_name: "Tomás Rey", email: "tomas.rey@example.com", dog_name: "Chispa" }), people);
  assert.deepEqual([d.kind, d.method, d.status], ["new", "new_person", "auto_linked"]);
});

test("same dog name, different owner is NOT a match (two dogs called Luna)", () => {
  const pablo = person("P-010", { emails: ["pablo@example.com"], names: ["pablo herrero"], dogs: ["luna"] });
  const d = resolveRow(groom({ client_name: "Diego Prieto", email: "diego@example.com", dog_name: "Luna" }), [pablo]);
  assert.equal(d.method, "new_person");
});

test("an identical row exported twice is recognised by its signature (id ignored, spaces trimmed)", async () => {
  const { rowSignature } = await import("../lib/pipeline");
  const a = { raw_grooming_id: "G-0001", client_name: "Ana Gil", phone: "612345678", email: "ana@example.com", dog_name: "Toby", appointment_at: "2026-01-01 10:00" };
  assert.equal(rowSignature("source_grooming", a), rowSignature("source_grooming", { ...a, raw_grooming_id: "G-0999", client_name: " Ana Gil " }));
  assert.notEqual(rowSignature("source_grooming", a), rowSignature("source_grooming", { ...a, appointment_at: "2026-02-01 10:00" }));
  assert.notEqual(rowSignature("source_grooming", a), rowSignature("source_daycare", a));
});
