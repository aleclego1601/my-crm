/**
 * Unit tests for the normalisation functions. Run: npm test
 * Each function gets the clean case, the ugly cases, and the "must return null" case.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeEmail, normalizePhone, normalizeName, normalizeDogName, normalizeDate, normalizeAmount, displayName } from "../lib/normalize";

test("email: trims and lowercases", () => {
  assert.equal(normalizeEmail("  Maria.Lopez@Example.COM "), "maria.lopez@example.com");
});
test("email: keeps +tags and dots (documented decision)", () => {
  assert.equal(normalizeEmail("ana+shop@example.com"), "ana+shop@example.com");
});
test("email: unusable values return null, never guessed", () => {
  for (const bad of ["", "   ", "n/a", "ana.garcia@", "ana.garcia@example", "ana garcia@example.com", null, undefined]) {
    assert.equal(normalizeEmail(bad), null, String(bad));
  }
});

test("phone: every Spanish format becomes +34XXXXXXXXX", () => {
  for (const v of ["612345678", "+34 612 345 678", "612-345-678", "(+34) 612 34 56 78", "0034612345678", "612 34 56 78"]) {
    assert.equal(normalizePhone(v), "+34612345678", v);
  }
});
test("phone: wrong length or prefix returns null", () => {
  for (const bad of ["12345", "51234567", "6123456789", "+44 7700 900123", "", "abc"]) {
    assert.equal(normalizePhone(bad), null, bad);
  }
});
test("phone: letters are not stripped silently", () => {
  assert.equal(normalizePhone("612a345678"), null);
});

test("name: comparison form strips accents, case and spaces", () => {
  assert.equal(normalizeName("MARÍA  LÓPEZ "), "maria lopez");
  assert.equal(normalizeName("María López"), normalizeName("maria lopez"));
});
test("name: a phone typed into the name field returns null", () => {
  assert.equal(normalizeName("612 345 678"), null);
  assert.equal(normalizeName(""), null);
});
test("name: display form keeps accents", () => {
  assert.equal(displayName("  MARÍA   lópez "), "María López");
});

test("date: both formats parse to the same day", () => {
  assert.equal(normalizeDate("2025-03-07")?.slice(0, 10), "2025-03-07");
  assert.equal(normalizeDate("07/03/2025")?.slice(0, 10), "2025-03-07");
  assert.equal(normalizeDate("2025-03-07 18:45"), "2025-03-07T18:45:00.000Z");
});
test("date: impossible or ambiguous dates return null", () => {
  for (const bad of ["31/02/2025", "2025-13-01", "7/3/25", "yesterday", ""]) {
    assert.equal(normalizeDate(bad), null, bad);
  }
});

test("amount: dot or comma decimals, nothing else", () => {
  assert.equal(normalizeAmount("45,00"), 45);
  assert.equal(normalizeAmount("12.90"), 12.9);
  assert.equal(normalizeAmount("12€"), null);
  assert.equal(normalizeAmount("-5"), null);
});

test("name: courtesy titles are dropped (Sr., Sra., Don, Doña)", () => {
  assert.equal(normalizeName("Sra. Lucía  Romero"), "lucia romero");
  assert.equal(normalizeName("sr javier moreno"), "javier moreno");
  assert.equal(normalizeName("Doña Carmen Ruiz"), "carmen ruiz");
  assert.equal(displayName("Sra. LUCÍA romero"), "Lucía Romero");
});
test("dog name: same rules, no titles involved", () => {
  assert.equal(normalizeDogName("  Nála "), "nala");
  assert.equal(normalizeDogName("Rocky  II"), "rocky ii");
  assert.equal(normalizeDogName(""), null);
});
test("date: datetime-local and ISO with seconds are accepted", () => {
  assert.equal(normalizeDate("2026-12-12T10:30"), "2026-12-12T10:30:00.000Z");
  assert.equal(normalizeDate("12/12/2026 10:30"), "2026-12-12T10:30:00.000Z");
});
