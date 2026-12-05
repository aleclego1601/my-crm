/**
 * Segments are RULES. We store these criteria as JSON and re-run them every time.
 *
 * The query ALWAYS starts from audience_email or audience_sms. Those views already
 * exclude anyone without consent (or without an address) for the channel, so no
 * criterion here can ever bring a non-consented contact into an audience.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type Channel = "email" | "sms";
export const SERVICES = ["boarding", "grooming", "daycare", "vet", "shop"] as const;
export type Service = (typeof SERVICES)[number];
export const LIFECYCLES = ["prospect", "new_customer", "repeat", "lapsed"] as const;
export const VALUE_CLUSTERS = ["Champions", "Loyal", "Promising", "New customers", "At risk", "Cannot lose them", "Hibernating", "Prospects"] as const;
export const ACQ_SOURCES = ["bookings", "vet", "shop", "adoptions"] as const;

export interface Criteria {
  lifecycle?: string[];
  valueClusters?: string[];
  acquisitionSource?: string[];
  usesServices?: Service[];
  neverServices?: Service[];
  minDaysSinceLast?: number;
  maxDaysSinceLast?: number;
  firstPurchaseMinDays?: number;
  firstPurchaseMaxDays?: number;
  maxPaidCount?: number;
  minTotalValue?: number;
  minFrequency12m?: number;
  topValueDecile?: number;
  adoptionApplicant?: boolean;
  adopter?: boolean;
  vetDueWithinDays?: number;
  consentOlderThanDays?: number;
  consentUnconfirmed?: boolean;
}

const SERVICE_COLUMN: Record<Service, string> = {
  boarding: "uses_boarding",
  grooming: "uses_grooming",
  daycare: "uses_daycare",
  vet: "uses_vet",
  shop: "uses_shop",
};

export const audienceView = (channel: Channel) => (channel === "sms" ? "audience_sms" : "audience_email");

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const daysFromNow = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

// The query builder type is complex; we only need its filter methods.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyCriteria(q: any, c: Criteria): any {
  if (c.lifecycle?.length) q = q.in("lifecycle_stage", c.lifecycle);
  if (c.valueClusters?.length) q = q.in("value_cluster", c.valueClusters);
  if (c.acquisitionSource?.length) q = q.in("acquisition_source", c.acquisitionSource);
  for (const s of c.usesServices ?? []) q = q.eq(SERVICE_COLUMN[s], true);
  for (const s of c.neverServices ?? []) q = q.eq(SERVICE_COLUMN[s], false);
  if (isNum(c.minDaysSinceLast)) q = q.gte("days_since_last_interaction", c.minDaysSinceLast);
  if (isNum(c.maxDaysSinceLast)) q = q.lte("days_since_last_interaction", c.maxDaysSinceLast);
  if (isNum(c.firstPurchaseMinDays)) q = q.gte("days_since_first_purchase", c.firstPurchaseMinDays);
  if (isNum(c.firstPurchaseMaxDays)) q = q.lte("days_since_first_purchase", c.firstPurchaseMaxDays);
  if (isNum(c.maxPaidCount)) q = q.lte("paid_count", c.maxPaidCount);
  if (isNum(c.minTotalValue)) q = q.gte("total_value_eur", c.minTotalValue);
  if (isNum(c.minFrequency12m)) q = q.gte("frequency_12m", c.minFrequency12m);
  if (isNum(c.topValueDecile)) q = q.lte("value_decile", c.topValueDecile);
  if (c.adoptionApplicant === true) q = q.eq("is_adoption_applicant", true);
  if (c.adopter === true) q = q.eq("is_adopter", true);
  if (isNum(c.vetDueWithinDays)) q = q.not("next_vet_due", "is", null).lte("next_vet_due", daysFromNow(c.vetDueWithinDays));
  if (isNum(c.consentOlderThanDays)) q = q.lt("consent_email_captured_at", daysFromNow(-c.consentOlderThanDays));
  if (c.consentUnconfirmed === true) q = q.is("consent_email_confirmed_at", null);
  return q;
}

export async function countSegment(sb: SupabaseClient, channel: Channel, c: Criteria): Promise<number> {
  const { count, error } = await applyCriteria(sb.from(audienceView(channel)).select("contact_id", { count: "exact", head: true }), c);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

/** Plain-English description of a rule, shown next to every count. */
export function describe(channel: Channel, c: Criteria): string[] {
  const out: string[] = [`Has granted ${channel === "sms" ? "SMS" : "email"} consent and has a usable ${channel === "sms" ? "phone" : "email"} (always applied)`];
  if (c.lifecycle?.length) out.push(`Lifecycle stage is ${c.lifecycle.join(" or ")}`);
  if (c.valueClusters?.length) out.push(`Value cluster is ${c.valueClusters.join(" or ")}`);
  if (c.acquisitionSource?.length) out.push(`First seen in ${c.acquisitionSource.join(" or ")}`);
  if (c.usesServices?.length) out.push(`Has used ${c.usesServices.join(" and ")}`);
  if (c.neverServices?.length) out.push(`Has never used ${c.neverServices.join(" nor ")}`);
  if (isNum(c.minDaysSinceLast)) out.push(`No interaction in the last ${c.minDaysSinceLast} days`);
  if (isNum(c.maxDaysSinceLast)) out.push(`Interacted in the last ${c.maxDaysSinceLast} days`);
  if (isNum(c.firstPurchaseMinDays) || isNum(c.firstPurchaseMaxDays))
    out.push(`First purchase between ${c.firstPurchaseMinDays ?? 0} and ${c.firstPurchaseMaxDays ?? "∞"} days ago`);
  if (isNum(c.maxPaidCount)) out.push(`At most ${c.maxPaidCount} paid visit(s) ever`);
  if (isNum(c.minTotalValue)) out.push(`Lifetime value ≥ €${c.minTotalValue}`);
  if (isNum(c.minFrequency12m)) out.push(`At least ${c.minFrequency12m} paid visits in the last 12 months`);
  if (isNum(c.topValueDecile)) out.push(`In the top ${c.topValueDecile * 10}% by lifetime value`);
  if (c.adoptionApplicant) out.push("Has applied to adopt a shelter dog");
  if (c.adopter) out.push("Has adopted a shelter dog");
  if (isNum(c.vetDueWithinDays)) out.push(`Next vaccination due within ${c.vetDueWithinDays} days`);
  if (isNum(c.consentOlderThanDays)) out.push(`Email consent captured more than ${c.consentOlderThanDays} days ago`);
  if (c.consentUnconfirmed) out.push("Email consent never confirmed (no double opt-in)");
  return out;
}

/** Only accept known keys from the browser. */
export function sanitizeCriteria(input: unknown): Criteria {
  const c = (input ?? {}) as Record<string, unknown>;
  const arr = (v: unknown, allowed: readonly string[]) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && allowed.includes(x)) : undefined;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
  const out: Criteria = {
    lifecycle: arr(c.lifecycle, LIFECYCLES),
    valueClusters: arr(c.valueClusters, VALUE_CLUSTERS),
    acquisitionSource: arr(c.acquisitionSource, ACQ_SOURCES),
    usesServices: arr(c.usesServices, SERVICES) as Service[] | undefined,
    neverServices: arr(c.neverServices, SERVICES) as Service[] | undefined,
    minDaysSinceLast: n(c.minDaysSinceLast),
    maxDaysSinceLast: n(c.maxDaysSinceLast),
    firstPurchaseMinDays: n(c.firstPurchaseMinDays),
    firstPurchaseMaxDays: n(c.firstPurchaseMaxDays),
    maxPaidCount: n(c.maxPaidCount),
    minTotalValue: n(c.minTotalValue),
    minFrequency12m: n(c.minFrequency12m),
    topValueDecile: n(c.topValueDecile),
    adoptionApplicant: c.adoptionApplicant === true ? true : undefined,
    adopter: c.adopter === true ? true : undefined,
    vetDueWithinDays: n(c.vetDueWithinDays),
    consentOlderThanDays: n(c.consentOlderThanDays),
    consentUnconfirmed: c.consentUnconfirmed === true ? true : undefined,
  };
  for (const k of Object.keys(out) as (keyof Criteria)[]) {
    const v = out[k];
    if (v === undefined || (Array.isArray(v) && v.length === 0)) delete out[k];
  }
  return out;
}
