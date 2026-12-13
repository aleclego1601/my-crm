/**
 * The customer lifecycle: FIVE stages, and every active person is in exactly one.
 *
 *   New Leads      wrote to us on the web, no visit yet
 *   New Customers  came at least once, but has not repeated in any line yet (grooming ≤ 1 and daycare ≤ 1)
 *   Champions      top 10 % of active customers by value (value_decile = 1, computed in the `person` view)
 *   Loyals         every other repeat customer (2+ visits in at least one line)
 *   At Risk        has visited, but the last visit was more than 270 days ago (wins over the others)
 *
 * Grooming and daycare are counted apart because they are two different needs.
 */
import type { Person } from "./types";

export type Stage = "new_lead" | "new_customer" | "loyal" | "champion" | "at_risk";

export const AT_RISK_DAYS = 270;

export const STAGES: { key: Stage; name: string; short: string; who: string; gets: string }[] = [
  { key: "new_lead", name: "New Leads", short: "Asked, never came", who: "Filled in the web form, no visit yet.", gets: "Welcome email with a first-visit offer, while the lead is fresh (30 days)." },
  { key: "new_customer", name: "New Customers", short: "Came once", who: "Visited, but has not repeated in any line yet.", gets: "The Journey trigger (just below): daycare message on day 21, grooming on day 42 after the first visit." },
  { key: "loyal", name: "Loyals", short: "Repeat customers", who: "Came back at least twice in one line, not in the top 10 %.", gets: "If they use one line only: cross-sell the other one." },
  { key: "champion", name: "Champions", short: "Top 10 % by value", who: "The 10 % of active customers who spend the most.", gets: "Priority booking for busy dates. No discount." },
  { key: "at_risk", name: "At Risk", short: "Gone quiet", who: `Last visit more than ${AT_RISK_DAYS} days ago (about 9 months).`, gets: "ONE reactivation message, no discount. No visit 60 days later: suppressed." },
];
export const STAGE_BY_KEY = Object.fromEntries(STAGES.map((s) => [s.key, s])) as Record<Stage, (typeof STAGES)[number]>;

export function stageOf(p: Pick<Person, "grooming_count" | "daycare_count" | "recency_days" | "value_decile">): Stage {
  const g = Number(p.grooming_count), d = Number(p.daycare_count);
  if (g + d === 0) return "new_lead";
  if (p.recency_days != null && Number(p.recency_days) > AT_RISK_DAYS) return "at_risk";
  if (g <= 1 && d <= 1) return "new_customer";
  if (p.value_decile === 1) return "champion"; // top 10 % by value among active customers
  return "loyal";
}
