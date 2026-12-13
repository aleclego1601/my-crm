/** Contact rules: no overlapping or repeated messages. Run: npm test */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPolicy, rankOf } from "../lib/contact-policy";
import type { TriggerRow } from "../lib/trigger";
import type { Person } from "../lib/types";

const P = (id: string, o: Partial<Person> = {}): Person => ({
  person_id: id, merged_into_person_id: null, full_name: id, name_norm: null, email_norm: `${id}@example.com`, phone_norm: null, postal_code: null,
  district_or_city: null, lifecycle_stage: "repeat", consent_marketing: true, consent_channel: "email", consent_updated_at: null, suppressed_flag: false,
  suppression_reason: null, is_reachable: true, grooming_count: 5, daycare_count: 1, total_visits: 6, total_spend_eur: 0, recency_days: 10,
  has_future_booking: false, last_visit_at: null, first_visit_at: null, source_count: 1, dogs_count: 1, open_reviews: 0, last_lead_at: null,
  lead_recency_days: null, lead_interest: null, ...o,
} as Person);

const segments = [
  { segment_id: 1, name: "Champions", criteria: { groomingCountGt: 3, daycareCountGte: 1, recencyDaysLte: 180 } },
  { segment_id: 9, name: "Big spenders", criteria: { groomingCountGt: 3 } }, // custom: lowest priority
];
const NOW = Date.parse("2026-12-13T12:00:00Z");
const champions = { kind: "segment" as const, segmentId: 1, name: "Champions" };
const custom = { kind: "segment" as const, segmentId: 9, name: "Big spenders" };
const campaigns = [
  { campaign_id: 1, kind: "segment", segment_id: 1, name: "Segment: Champions" },
  { campaign_id: 2, kind: "journey", segment_id: null, name: "Journey" },
];

test("priority order: journey first, custom segments last", () => {
  assert.ok(rankOf("journey") < rankOf("New Leads"));
  assert.ok(rankOf("New Leads") < rankOf("At Risk"));
  assert.ok(rankOf("Loyals") < rankOf("Champions"));
  assert.ok(rankOf("Champions") < rankOf("Big spenders"));
});

test("1 message every 30 days, whatever the source; held out and failed do not count", () => {
  const policy = buildPolicy({
    persons: [P("P-001"), P("P-002"), P("P-003")], segments: [segments[0]], triggerRows: [], campaigns, now: NOW,
    messages: [
      { person_id: "P-001", campaign_id: 2, status: "logged", sent_at: "2026-12-01T10:00:00Z" }, // journey 12 days ago
      { person_id: "P-002", campaign_id: 2, status: "held_out", sent_at: "2026-12-01T10:00:00Z" },
      { person_id: "P-003", campaign_id: 2, status: "failed", sent_at: "2026-12-01T10:00:00Z" },
    ],
  });
  const h = policy.hold("P-001", champions);
  assert.equal(h?.code, "frequency_cap");
  assert.equal(h?.until, "2026-12-31");
  assert.match(h!.text, /12 days ago/);
  assert.equal(policy.hold("P-002", champions), null);
  assert.equal(policy.hold("P-003", champions), null);
  assert.equal(policy.hold("P-001", { kind: "journey" })?.code, "frequency_cap");
});

test("never the same segment message twice, even after 30 days", () => {
  const policy = buildPolicy({
    persons: [P("P-001")], segments: [segments[0]], triggerRows: [], campaigns, now: NOW,
    messages: [{ person_id: "P-001", campaign_id: 1, status: "sent", sent_at: "2026-09-01T10:00:00Z" }],
  });
  assert.equal(policy.hold("P-001", champions)?.code, "already_received");
});

test("journey people (waiting or in the window, control too) get no segment message", () => {
  const row = (id: string, state: "waiting" | "entered", group: "activated" | "control" | null) =>
    ({ person: P(id), state, group, converted: null, entryDate: "2026-12-20", windowEnd: "2027-01-19" }) as unknown as TriggerRow;
  const policy = buildPolicy({
    persons: [P("P-004"), P("P-005"), P("P-010")], segments: [segments[0]], campaigns, messages: [], now: NOW,
    triggerRows: [row("P-004", "waiting", null), row("P-005", "entered", "activated"), row("P-010", "entered", "control")],
  });
  for (const id of ["P-004", "P-005", "P-010"]) assert.equal(policy.hold(id, champions)?.code, "journey_first", id);
  const { ready, held } = policy.split([P("P-004"), P("P-010"), P("P-020")], champions);
  assert.deepEqual(ready.map((p) => p.person_id), ["P-020"]);
  assert.equal(held.length, 2);
});

test("someone in two segments gets the higher-priority one first", () => {
  const policy = buildPolicy({ persons: [P("P-001")], segments, triggerRows: [], campaigns, messages: [], now: NOW });
  assert.equal(policy.hold("P-001", champions), null);
  assert.equal(policy.hold("P-001", custom)?.code, "higher_priority");
});

test("At Risk has a defined stop: no visit 60 days after the reactivation message means suppression", async () => {
  const { reactivationStops } = await import("../lib/contact-policy");
  const atRisk = { segment_id: 4, name: "At Risk", criteria: { stage: "at_risk" } };
  const camps = [...campaigns, { campaign_id: 3, kind: "segment", segment_id: 4, name: "Segment: At Risk" }];
  const persons = [
    P("P-001", { last_visit_at: "2025-12-01T10:00:00Z" }), // ignored it, 72 days ago -> stopped
    P("P-002", { last_visit_at: "2026-11-02T10:00:00Z" }), // came back after the message
    P("P-003", { last_visit_at: "2025-11-01T10:00:00Z" }), // message 20 days ago -> still waiting
  ];
  const messages = [
    { person_id: "P-001", campaign_id: 3, status: "sent", sent_at: "2026-10-02T10:00:00Z" },
    { person_id: "P-002", campaign_id: 3, status: "sent", sent_at: "2026-10-02T10:00:00Z" },
    { person_id: "P-003", campaign_id: 3, status: "logged", sent_at: "2026-11-23T10:00:00Z" },
  ];
  const stops = reactivationStops({ persons, campaigns: camps, messages, segments: [atRisk], now: NOW });
  const by = Object.fromEntries(stops.map((s) => [s.person.person_id, s]));
  assert.equal(by["P-001"].status, "stopped");
  assert.equal(by["P-001"].stopDate, "2026-12-01");
  assert.equal(by["P-002"].status, "came_back");
  assert.equal(by["P-003"].status, "waiting");

  const policy = buildPolicy({ persons, segments: [atRisk, segments[0]], triggerRows: [], campaigns: camps, messages, now: NOW });
  assert.equal(policy.hold("P-001", champions)?.code, "reactivation_stop", "nobody writes again to someone who ignored the reactivation");
});
