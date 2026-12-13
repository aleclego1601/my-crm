/** Loyals = repeat customers of ONE service line. Run: npm test */
import { test } from "node:test";
import assert from "node:assert/strict";
import { describe as describeRule, matchesBehaviour, type Criteria } from "../lib/segments";
import { defaultTemplate, personalize, toRecipients } from "../lib/campaigns";
import type { Person } from "../lib/types";

const LOYALS: Criteria = { oneServiceVisitsGte: 2, recencyDaysLte: 180 };
const CHAMPIONS: Criteria = { groomingCountGt: 3, daycareHotelCountGte: 1, recencyDaysLte: 180 };
const AT_RISK: Criteria = { totalVisitsEq: 1, recencyDaysGt: 270, hasFutureBooking: false };

const P = (g: number, dh: number, o: Partial<Person> = {}): Person => ({
  person_id: "P-030", merged_into_person_id: null, full_name: "Elena Navarro", name_norm: null, email_norm: "elena@example.com", phone_norm: null,
  postal_code: null, district_or_city: null, lifecycle_stage: g + dh > 1 ? "repeat" : "first_time", consent_marketing: true, consent_channel: "email",
  consent_updated_at: null, suppressed_flag: false, suppression_reason: null, is_reachable: true, grooming_count: g, daycare_hotel_count: dh,
  total_visits: g + dh, total_spend_eur: 0, recency_days: 30, has_future_booking: false, last_visit_at: null, first_visit_at: null, source_count: 1,
  dogs_count: 1, open_reviews: 0, last_lead_at: null, lead_recency_days: null, lead_interest: null, ...o,
} as Person);

test("Loyals: 2+ visits on one line and none on the other", () => {
  assert.equal(matchesBehaviour(P(2, 0), LOYALS), true, "groomer with 2 visits");
  assert.equal(matchesBehaviour(P(0, 2), LOYALS), true, "daycare/hotel with 2 visits");
  assert.equal(matchesBehaviour(P(0, 5), LOYALS), true);
  assert.equal(matchesBehaviour(P(1, 0), LOYALS), false, "one visit is not loyal yet");
  assert.equal(matchesBehaviour(P(2, 1), LOYALS), false, "uses both lines: no cross-sell needed");
  assert.equal(matchesBehaviour(P(0, 3, { recency_days: 200 }), LOYALS), false, "not seen in 6 months");
});

test("Loyals never overlaps Champions or At Risk", () => {
  for (let g = 0; g <= 6; g++)
    for (let dh = 0; dh <= 6; dh++)
      for (const rec of [10, 200, 300]) {
        const p = P(g, dh, { recency_days: rec });
        if (matchesBehaviour(p, LOYALS)) {
          assert.equal(matchesBehaviour(p, CHAMPIONS), false, `champion ${g}/${dh}`);
          assert.equal(matchesBehaviour(p, AT_RISK), false, `at risk ${g}/${dh}`);
        }
      }
});

test("rule is shown in words with the OR", () => {
  assert.match(describeRule(LOYALS).join(" AND "), /\(grooming_count ≥ 2 AND daycare_hotel_count = 0\) OR \(daycare_hotel_count ≥ 2 AND grooming_count = 0\)/);
});

test("Loyals message offers the line they have not tried", () => {
  const t = defaultTemplate("Loyals");
  const [groomer] = toRecipients([P(3, 0)], []);
  const [daycare] = toRecipients([P(0, 3)], []);
  assert.match(personalize(t.body, groomer), /regular at our grooming salon[^]*try a day at daycare or a night at our dog hotel/);
  assert.match(personalize(t.body, daycare), /regular at our daycare and hotel[^]*try a first grooming session/);
  assert.doesNotMatch(personalize(t.subject + t.body, daycare), /\{\w+\}/);
});
