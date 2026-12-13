/**
 * The customer lifecycle: FIVE stages, and every active person is in exactly one.
 *
 *   New Leads      wrote to us on the web, no visit yet
 *   New Customers  came at least once, but has not repeated in any line yet (grooming ≤ 1 and daycare ≤ 1)
 *   Loyals         repeats in ONE line only (2+ grooming and no daycare, or 2+ daycare and no grooming)
 *   Champions      uses BOTH lines and repeats (grooming ≥ 1, daycare ≥ 1, one of them ≥ 2)
 *   At Risk        has visited, but the last visit was more than 270 days ago (wins over the others)
 *
 * Grooming and daycare are counted apart because they are two different needs.
 */
import type { Person } from "./types";

export type Stage = "new_lead" | "new_customer" | "loyal" | "champion" | "at_risk";

export const AT_RISK_DAYS = 270;

export const STAGES: { key: Stage; name: string; short: string; who: string; gets: string }[] = [
  { key: "new_lead", name: "New Leads", short: "Asked, never came", who: "Filled in the web form, no visit yet.", gets: "Welcome email with a first-visit offer, while the lead is fresh (30 days)." },
  { key: "new_customer", name: "New Customers", short: "Came once", who: "Visited, but has not repeated in any line yet.", gets: "Automatic journey: daycare on day 21, grooming on day 42 after the first visit." },
  { key: "loyal", name: "Loyals", short: "Repeats one line", who: "2+ visits in grooming OR daycare, never the other.", gets: "Cross-sell: try the line they have not used yet." },
  { key: "champion", name: "Champions", short: "Repeats, both lines", who: "Uses grooming AND daycare and repeats.", gets: "Priority booking for busy dates. No discount." },
  { key: "at_risk", name: "At Risk", short: "Gone quiet", who: `Last visit more than ${AT_RISK_DAYS} days ago (about 9 months).`, gets: "Reactivation message: we miss {dog_name}." },
];
export const STAGE_BY_KEY = Object.fromEntries(STAGES.map((s) => [s.key, s])) as Record<Stage, (typeof STAGES)[number]>;

export function stageOf(p: Pick<Person, "grooming_count" | "daycare_count" | "recency_days">): Stage {
  const g = Number(p.grooming_count), d = Number(p.daycare_count);
  if (g + d === 0) return "new_lead";
  if (p.recency_days != null && Number(p.recency_days) > AT_RISK_DAYS) return "at_risk";
  if (g <= 1 && d <= 1) return "new_customer";
  if (g === 0 || d === 0) return "loyal";
  return "champion";
}
