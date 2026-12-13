/** Lifecycle stages and the two-line welcome journey. Run: npm test */
import { test } from "node:test";
import assert from "node:assert/strict";
import { stageOf } from "../lib/lifecycle";
import { evaluateTrigger } from "../lib/trigger";
import type { Interaction, Person } from "../lib/types";

const S = (g: number, d: number, rec: number | null = 20, decile: number | null = 5) =>
  stageOf({ grooming_count: g, daycare_count: d, recency_days: rec, value_decile: decile });

test("the five stages", () => {
  assert.equal(S(0, 0, null), "new_lead");
  assert.equal(S(1, 0), "new_customer");
  assert.equal(S(0, 1), "new_customer");
  assert.equal(S(1, 1), "new_customer", "tried both once: not repeated yet");
  assert.equal(S(2, 0), "loyal");
  assert.equal(S(0, 3), "loyal");
  assert.equal(S(2, 1), "loyal", "using both lines is not enough: Champions are the top 10 % by value");
  assert.equal(S(1, 2), "loyal");
  assert.equal(S(2, 0, 20, 1), "champion", "top decile, whatever the line");
  assert.equal(S(4, 3, 20, 2), "loyal", "second decile is still Loyals");
  assert.equal(S(1, 1, 20, 1), "new_customer", "a single visit per line is never a Champion yet");
  assert.equal(S(6, 6, 300, 1), "at_risk", "recency wins even for the top decile");
  assert.equal(S(5, 4, 300), "at_risk", "more than 270 days wins over everything");
  assert.equal(S(1, 0, 271), "at_risk");
});

test("every visited person falls in exactly one stage (no gaps, no overlaps)", () => {
  for (let g = 0; g <= 6; g++) for (let d = 0; d <= 6; d++) for (const rec of [5, 200, 271, 400]) {
    for (const dec of [1, 5, null]) {
      const s = S(g, d, g + d ? rec : null, dec);
      assert.ok(["new_lead", "new_customer", "loyal", "champion", "at_risk"].includes(s));
    }
  }
});

const REF = "2026-12-12";
const P = (id: string): Person => ({
  person_id: id, merged_into_person_id: null, full_name: id, name_norm: null, email_norm: `${id}@example.com`, phone_norm: null, postal_code: null,
  district_or_city: null, lifecycle_stage: "first_time", consent_marketing: true, consent_channel: "email", consent_updated_at: null, suppressed_flag: false,
  suppression_reason: null, is_reachable: true, grooming_count: 1, daycare_count: 0, total_visits: 1, total_spend_eur: 0, recency_days: 30,
  has_future_booking: false, last_visit_at: null, first_visit_at: null, source_count: 1, dogs_count: 1, open_reviews: 0, last_lead_at: null,
  lead_recency_days: null, lead_interest: null,
} as Person);
const V = (person_id: string, type: Interaction["type"], occurred_at: string) =>
  ({ interaction_id: person_id + occurred_at, person_id, dog_id: null, type, booked_at: null, occurred_at, ended_at: null, duration_units: null,
     status: "completed", amount_eur: null, channel: null, detail: null, source_name: "x", source_row_id: "x" }) as Interaction;

test("journey timing follows the line of the first visit: grooming day 42, daycare day 21", () => {
  const rows = evaluateTrigger([P("P-001"), P("P-002"), P("P-003")], [
    V("P-001", "grooming", "2026-11-12T10:00:00Z"), // 30 days ago: daycare would be in, grooming still waits
    V("P-002", "daycare", "2026-11-12T08:00:00Z"),
    V("P-003", "grooming", "2026-10-20T10:00:00Z"), // 53 days ago: in
  ], REF);
  const by = Object.fromEntries(rows.map((r) => [r.person.person_id, r]));
  assert.equal(by["P-001"].line, "grooming");
  assert.equal(by["P-001"].state, "waiting");
  assert.equal(by["P-001"].entryDate, "2026-12-24");
  assert.equal(by["P-002"].state, "entered");
  assert.equal(by["P-002"].entryDate, "2026-12-03");
  assert.equal(by["P-003"].state, "entered");
});
