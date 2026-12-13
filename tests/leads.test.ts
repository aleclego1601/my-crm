/** New Leads segment: criteria, welcome text and success measure. Run: npm test */
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchesBehaviour, type Criteria } from "../lib/segments";
import { defaultTemplate, personalize, toRecipients } from "../lib/campaigns";
import { leadConversion } from "../lib/leads";
import type { Interaction, Person } from "../lib/types";

const NEW_LEADS: Criteria = { lifecycleStages: ["prospect"], leadRecencyDaysLte: 30, hasFutureBooking: false, noOpenReview: true };

const P = (o: Partial<Person>): Person => ({
  person_id: "P-020", merged_into_person_id: null, full_name: "Paula Ibáñez", name_norm: null, email_norm: "paula@example.com", phone_norm: null,
  postal_code: null, district_or_city: null, lifecycle_stage: "prospect", consent_marketing: true, consent_channel: "email", consent_updated_at: null,
  suppressed_flag: false, suppression_reason: null, is_reachable: true, grooming_count: 0, daycare_hotel_count: 0, total_visits: 0, total_spend_eur: 0,
  recency_days: null, has_future_booking: false, last_visit_at: null, first_visit_at: null, source_count: 1, dogs_count: 1, open_reviews: 0,
  last_lead_at: "2026-12-03T10:00:00Z", lead_recency_days: 9, lead_interest: "grooming", ...o,
} as Person);

test("New Leads: recent prospect without booking and without open review", () => {
  assert.equal(matchesBehaviour(P({}), NEW_LEADS), true);
  assert.equal(matchesBehaviour(P({ lead_recency_days: 31 }), NEW_LEADS), false);
  assert.equal(matchesBehaviour(P({ lifecycle_stage: "first_time" }), NEW_LEADS), false);
  assert.equal(matchesBehaviour(P({ has_future_booking: true }), NEW_LEADS), false);
  assert.equal(matchesBehaviour(P({ open_reviews: 1 }), NEW_LEADS), false);
  assert.equal(matchesBehaviour(P({ lead_recency_days: null }), NEW_LEADS), false);
});

test("welcome email names the service the lead asked about", () => {
  const t = defaultTemplate("New Leads");
  const [groom] = toRecipients([P({})], []);
  const [hotel] = toRecipients([P({ lead_interest: "hotel" })], []);
  assert.match(personalize(t.body, groom), /a grooming session/);
  assert.match(personalize(t.body, hotel), /a night at our dog hotel/);
  assert.doesNotMatch(personalize(t.body, groom), /\{service\}/);
});

const I = (person_id: string, type: Interaction["type"], occurred_at: string, status: Interaction["status"] = "completed") =>
  ({ interaction_id: occurred_at + person_id, person_id, dog_id: null, type, booked_at: null, occurred_at, ended_at: null, duration_units: null, status,
     amount_eur: null, channel: null, detail: null, source_name: "x", source_row_id: "x" } as Interaction);

test("lead conversion: converted, not converted, still measuring, existing customers skipped", () => {
  const persons = ["A", "B", "C", "D"].map((id) => P({ person_id: id }));
  const r = leadConversion(persons, [
    I("A", "lead", "2026-10-01T10:00:00Z"), I("A", "grooming", "2026-10-20T10:00:00Z"),   // converted in 19 days
    I("B", "lead", "2026-10-01T10:00:00Z"), I("B", "grooming", "2026-11-20T10:00:00Z"),   // too late: not converted
    I("C", "lead", "2026-12-01T10:00:00Z"),                                                // window still open
    I("D", "daycare", "2026-09-01T10:00:00Z"), I("D", "lead", "2026-10-01T10:00:00Z"),    // already a customer: skipped
  ], "2026-12-12");
  assert.deepEqual(r, { measured: 2, converted: 1, measuring: 1, rate: 0.5 });
});
