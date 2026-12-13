/** Campaign recipients and texts. Run: npm test */
import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultTemplate, deliveryMode, mailtoLink, personalize, toRecipients, whatsappLink } from "../lib/campaigns";
import type { Dog, Person } from "../lib/types";

const base = {
  merged_into_person_id: null, name_norm: null, postal_code: null, district_or_city: null, lifecycle_stage: "repeat", consent_updated_at: null,
  suppressed_flag: false, suppression_reason: null, grooming_count: 4, daycare_count: 1, total_visits: 5, total_spend_eur: 200, recency_days: 10,
  has_future_booking: false, last_visit_at: null, first_visit_at: null, source_count: 1, dogs_count: 1, open_reviews: 0,
} as const;
const P = (o: Partial<Person>): Person => ({ ...base, person_id: "P-001", full_name: "Lucía Romero", email_norm: "lucia@example.com", phone_norm: "+34612345101", consent_marketing: true, consent_channel: "email", is_reachable: true, ...o } as Person);
const dogs: Dog[] = [{ dog_id: "D-001", person_id: "P-001", dog_name: "Bruno", dog_name_norm: "bruno", breed: null, size_or_age: null, care_notes: null, grooming_notes: null, vaccine_status: null, merged_into_dog_id: null }];

test("recipients: only reachable persons, each on their consented channel", () => {
  const r = toRecipients(
    [P({}), P({ person_id: "P-002", consent_channel: "whatsapp_sms" }), P({ person_id: "P-003", is_reachable: false, consent_marketing: false }), P({ person_id: "P-004", merged_into_person_id: "P-001" })],
    dogs,
  );
  assert.deepEqual(r.map((x) => [x.person.person_id, x.channel, x.address]), [["P-001", "email", "lucia@example.com"], ["P-002", "whatsapp_sms", "+34612345101"]]);
});

test("personalisation uses first name and dog name", () => {
  const [r] = toRecipients([P({})], dogs);
  assert.equal(personalize(defaultTemplate("At Risk").subject, r), "We miss Bruno");
  assert.match(personalize(defaultTemplate("journey").body, r), /^Hi Lucía,/);
});

test("Outlook link puts everyone in BCC; WhatsApp link uses digits only", () => {
  const m = mailtoLink(["a@example.com", "b@example.com"], "Hi there", "Line 1", true);
  assert.ok(m.startsWith("mailto:?bcc=a%40example.com%2Cb%40example.com"));
  assert.ok(m.includes("subject=Hi%20there"));
  assert.ok(whatsappLink("+34612345101", "hola").startsWith("https://wa.me/34612345101?text="));
});

test("without both RESEND_API_KEY and EMAIL_TEST_RECIPIENT nothing is really sent", () => {
  delete process.env.RESEND_API_KEY;
  process.env.EMAIL_TEST_RECIPIENT = "me@example.com";
  assert.equal(deliveryMode(), "demo_log");
});

test("each segment and the journey have their own message", async () => {
  const { defaultTemplate: t } = await import("../lib/campaigns");
  const subjects = ["Champions", "Loyals", "At Risk", "New Leads", "journey"].map((n) => t(n).subject);
  assert.equal(new Set(subjects).size, subjects.length);
  assert.doesNotMatch(t("journey").subject + t("journey").body, /priority/i);
  assert.match(t("journey:daycare").body, /second visit/);
  assert.match(t("journey:grooming").body, /same groomer/);
});

test("no discount in the journey: only prospects (New Leads) get an offer", async () => {
  const { defaultTemplate: t } = await import("../lib/campaigns");
  const money = /(\d+ ?%|discount|free |€ off|off your)/i;
  for (const k of ["journey:daycare", "journey:grooming", "Champions", "Loyals", "At Risk"]) assert.doesNotMatch(t(k).subject + t(k).body, money, k);
  assert.match(t("New Leads").subject + t("New Leads").body, /free/i);
});

