/** Journey trigger and segment rules on hand-made persons. Run: npm test */
import { test } from "node:test";
import assert from "node:assert/strict";
import { awaitingMessage, evaluateTrigger, isControl } from "../lib/trigger";
import { evaluate } from "../lib/segments";
import type { Interaction, Person } from "../lib/types";

const REF = "2026-12-12";
const base: Person = {
  person_id: "P-001", merged_into_person_id: null, full_name: "Test", name_norm: "test", email_norm: "t@example.com", phone_norm: null,
  postal_code: "28009", district_or_city: "Retiro", lifecycle_stage: "first_time", consent_marketing: true, consent_channel: "email",
  consent_updated_at: null, suppressed_flag: false, suppression_reason: null, is_reachable: true, grooming_count: 0, daycare_hotel_count: 1,
  total_visits: 1, total_spend_eur: 25, recency_days: 30, has_future_booking: false, last_visit_at: null, first_visit_at: null, source_count: 1,
  dogs_count: 1, open_reviews: 0, last_lead_at: null, lead_recency_days: null, lead_interest: null,
};
const P = (o: Partial<Person>): Person => ({ ...base, ...o });
let n = 0;
const I = (person_id: string, o: Partial<Interaction>): Interaction => ({
  interaction_id: `I-${++n}`, person_id, dog_id: null, type: "daycare", booked_at: null, occurred_at: "2026-11-01T08:00:00.000Z", ended_at: null,
  duration_units: 1, status: "completed", amount_eur: 25, channel: "web_form", detail: null, source_name: "x", source_row_id: String(n), ...o,
});

test("trigger: first stay 30 days ago, nothing else -> entered", () => {
  const p = P({ person_id: "P-001" });
  const [r] = evaluateTrigger([p], [I("P-001", { occurred_at: "2026-11-12T08:00:00Z", ended_at: "2026-11-12T18:00:00Z" })], REF);
  assert.equal(r.state, "entered");
  assert.equal(r.entryDate, "2026-12-03");
});

test("trigger: before day 21 -> waiting", () => {
  const [r] = evaluateTrigger([P({})], [I("P-001", { occurred_at: "2026-12-01T08:00:00Z", ended_at: "2026-12-01T18:00:00Z" })], REF);
  assert.equal(r.state, "waiting");
});

test("trigger: not reachable -> excluded with the reason", () => {
  const [r] = evaluateTrigger([P({ is_reachable: false, consent_marketing: false })], [I("P-001", { occurred_at: "2026-11-01T08:00:00Z" })], REF);
  assert.equal(r.state, "excluded");
  assert.match(r.reasons.join(), /no marketing consent/);
});

test("trigger: second booking made before day 21 -> excluded", () => {
  const stays = [
    I("P-001", { occurred_at: "2026-11-01T08:00:00Z", ended_at: "2026-11-03T18:00:00Z", type: "hotel" }),
    I("P-001", { occurred_at: "2026-12-24T08:00:00Z", booked_at: "2026-11-06T10:00:00Z", status: "scheduled", type: "hotel" }),
  ];
  const [r] = evaluateTrigger([P({ has_future_booking: true })], stays, REF);
  assert.equal(r.state, "excluded");
});

test("trigger: booking AFTER entry counts as a conversion, not an exclusion", () => {
  const stays = [
    I("P-002", { occurred_at: "2026-10-01T08:00:00Z", ended_at: "2026-10-01T18:00:00Z" }),
    I("P-002", { type: "grooming", occurred_at: "2026-11-15T10:00:00Z", booked_at: "2026-11-01T10:00:00Z" }),
  ];
  const [r] = evaluateTrigger([P({ person_id: "P-002" })], stays, REF);
  assert.deepEqual([r.state, r.converted], ["entered", true]);
});

test("trigger: merged person_ids are never evaluated", () => {
  assert.equal(evaluateTrigger([P({ merged_into_person_id: "P-009" })], [I("P-001", {})], REF).length, 0);
});

test("control group: 1 in 5, fixed by person_id", () => {
  assert.deepEqual(["P-005", "P-010", "P-011", "P-012"].map(isControl), [true, true, false, false]);
});

test("segments: unreachable people match the rule but are excluded from the audience", () => {
  const champions = { groomingCountGt: 3, daycareHotelCountGte: 1, recencyDaysLte: 180 };
  const a = P({ person_id: "P-001", grooming_count: 5, daycare_hotel_count: 1, recency_days: 10 });
  const b = P({ person_id: "P-002", grooming_count: 5, daycare_hotel_count: 1, recency_days: 10, is_reachable: false, consent_marketing: false });
  const c = P({ person_id: "P-003", grooming_count: 3, daycare_hotel_count: 1, recency_days: 10 }); // 3 is not > 3
  const r = evaluate([a, b, c], champions);
  assert.deepEqual([r.gross.length, r.reachable.length, r.excluded.length], [2, 1, 1]);
});

test("journey message goes only to entered people still inside the window, never twice", () => {
  const p = P({ person_id: "P-001" });
  const rows = evaluateTrigger([p], [I("P-001", { occurred_at: "2026-11-12T08:00:00Z", ended_at: "2026-11-12T18:00:00Z" })], REF);
  assert.equal(awaitingMessage(rows, new Set()).activated.length, 1);
  assert.equal(awaitingMessage(rows, new Set(["P-001"])).activated.length, 0);
  const old = evaluateTrigger([p], [I("P-001", { occurred_at: "2026-09-01T08:00:00Z", ended_at: "2026-09-20T18:00:00Z" })], REF);
  assert.equal(awaitingMessage(old, new Set()).activated.length, 0); // window closed: too late to send
});
