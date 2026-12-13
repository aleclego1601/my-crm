/**
 * A segment is a RULE (JSON criteria), evaluated live against the `person` view.
 * Reachability is not a criterion you can switch off: it is always applied last, so the
 * screen can show the gross match, who is excluded and why, and the reachable audience.
 */
import type { Person } from "./types";
import { stageOf, STAGE_BY_KEY, type Stage } from "./lifecycle";

export interface Criteria {
  /** lifecycle stage (lib/lifecycle.ts): every person is in exactly one */
  stage?: Stage;
  groomingCountGt?: number;
  groomingCountGte?: number;
  daycareCountGte?: number;
  daycareCountEq?: number;
  totalVisitsEq?: number;
  totalVisitsGte?: number;
  recencyDaysLte?: number;
  recencyDaysGt?: number;
  spendGte?: number;
  hasFutureBooking?: boolean;
  lifecycleStages?: string[];
  postalPrefix?: string;
  leadRecencyDaysLte?: number;
  noOpenReview?: boolean;
  /** Repeat customer of ONE service line: (grooming ≥ n AND daycare = 0) OR (daycare ≥ n AND grooming = 0). */
  oneServiceVisitsGte?: number;
}

/** Each criterion with its label, so the rule is always shown in words next to the count. */
export const CRITERIA_FIELDS: { key: keyof Criteria; label: string; kind: "number" | "boolean" | "stages" | "text" | "stage" }[] = [
  { key: "stage", label: "lifecycle stage =", kind: "stage" },
  { key: "groomingCountGt", label: "grooming_count >", kind: "number" },
  { key: "groomingCountGte", label: "grooming_count ≥", kind: "number" },
  { key: "daycareCountGte", label: "daycare_count ≥", kind: "number" },
  { key: "daycareCountEq", label: "daycare_count =", kind: "number" },
  { key: "totalVisitsEq", label: "total_visits =", kind: "number" },
  { key: "totalVisitsGte", label: "total_visits ≥", kind: "number" },
  { key: "recencyDaysLte", label: "recency_days ≤", kind: "number" },
  { key: "recencyDaysGt", label: "recency_days >", kind: "number" },
  { key: "spendGte", label: "total_spend_eur ≥", kind: "number" },
  { key: "hasFutureBooking", label: "has_future_booking =", kind: "boolean" },
  { key: "lifecycleStages", label: "lifecycle_stage in", kind: "stages" },
  { key: "postalPrefix", label: "postal_code starts with", kind: "text" },
  { key: "oneServiceVisitsGte", label: "visits on ONE line only (the other line = 0) ≥", kind: "number" },
  { key: "leadRecencyDaysLte", label: "days since web lead ≤", kind: "number" },
  { key: "noOpenReview", label: "no open identity review =", kind: "boolean" },
];

export function describe(c: Criteria): string[] {
  const out = ["is_reachable = true"];
  for (const f of CRITERIA_FIELDS) {
    const v = c[f.key];
    if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) continue;
    if (f.key === "stage") {
      out.push(`stage = ${STAGE_BY_KEY[v as Stage]?.name ?? String(v)}`);
      continue;
    }
    if (f.key === "oneServiceVisitsGte") {
      out.push(`((grooming_count ≥ ${v} AND daycare_count = 0) OR (daycare_count ≥ ${v} AND grooming_count = 0))`);
      continue;
    }
    out.push(`${f.label} ${Array.isArray(v) ? v.join(", ") : String(v)}`);
  }
  return out;
}

export function matchesBehaviour(p: Person, c: Criteria): boolean {
  const rec = p.recency_days;
  const n = (x: unknown) => Number(x);
  if (c.stage && stageOf(p) !== c.stage) return false;
  if (c.groomingCountGt != null && !(n(p.grooming_count) > c.groomingCountGt)) return false;
  if (c.groomingCountGte != null && !(n(p.grooming_count) >= c.groomingCountGte)) return false;
  if (c.daycareCountGte != null && !(n(p.daycare_count) >= c.daycareCountGte)) return false;
  if (c.daycareCountEq != null && !(n(p.daycare_count) === c.daycareCountEq)) return false;
  if (c.totalVisitsEq != null && !(n(p.total_visits) === c.totalVisitsEq)) return false;
  if (c.totalVisitsGte != null && !(n(p.total_visits) >= c.totalVisitsGte)) return false;
  if (c.oneServiceVisitsGte != null) {
    const g = n(p.grooming_count), dh = n(p.daycare_count), k = c.oneServiceVisitsGte;
    if (!((g >= k && dh === 0) || (dh >= k && g === 0))) return false;
  }
  if (c.recencyDaysLte != null && !(rec != null && n(rec) <= c.recencyDaysLte)) return false;
  if (c.recencyDaysGt != null && !(rec != null && n(rec) > c.recencyDaysGt)) return false;
  if (c.spendGte != null && !(n(p.total_spend_eur) >= c.spendGte)) return false;
  if (c.hasFutureBooking != null && p.has_future_booking !== c.hasFutureBooking) return false;
  if (c.lifecycleStages?.length && !c.lifecycleStages.includes(p.lifecycle_stage)) return false;
  if (c.postalPrefix && !(p.postal_code ?? "").startsWith(c.postalPrefix)) return false;
  if (c.leadRecencyDaysLte != null && !(p.lead_recency_days != null && n(p.lead_recency_days) <= c.leadRecencyDaysLte)) return false;
  // a person still in identity review may be a duplicate of an existing customer: do not welcome them as new
  if (c.noOpenReview && n(p.open_reviews) > 0) return false;
  return true;
}

/** Why a person cannot be contacted (empty = reachable). */
export function unreachableReasons(p: Person): string[] {
  const r: string[] = [];
  if (p.merged_into_person_id) r.push(`merged into ${p.merged_into_person_id}`);
  if (!p.consent_marketing) r.push("no marketing consent");
  if (p.suppressed_flag) r.push(`suppressed: ${p.suppression_reason ?? "on the suppression list"}`);
  if (p.consent_marketing && !p.suppressed_flag) {
    if (p.consent_channel === "email" && !p.email_norm) r.push("consent by email but no valid email");
    if (p.consent_channel === "whatsapp_sms" && !p.phone_norm) r.push("consent by WhatsApp/SMS but no valid phone");
  }
  if (!r.length && !p.is_reachable) r.push("no valid address for the consented channel");
  return r;
}

export function evaluate(persons: Person[], criteria: Criteria) {
  const active = persons.filter((p) => !p.merged_into_person_id);
  const gross = active.filter((p) => matchesBehaviour(p, criteria));
  const reachable = gross.filter((p) => p.is_reachable);
  const excluded = gross.filter((p) => !p.is_reachable).map((p) => ({ person: p, reasons: unreachableReasons(p) }));
  return { gross, reachable, excluded };
}

/** Reads criteria typed in a form: empty fields are ignored. */
export function criteriaFromForm(f: FormData): Criteria {
  const c: Criteria = {};
  for (const field of CRITERIA_FIELDS) {
    const raw = f.getAll(field.key).map(String).filter((v) => v.trim() !== "");
    if (!raw.length) continue;
    if (field.kind === "number") {
      const v = Number(raw[0]);
      if (Number.isFinite(v)) (c as Record<string, unknown>)[field.key] = v;
    } else if (field.kind === "boolean") {
      if (raw[0] === "true" || raw[0] === "false") (c as Record<string, unknown>)[field.key] = raw[0] === "true";
    } else if (field.kind === "stage") {
      (c as Record<string, unknown>)[field.key] = raw[0];
    } else if (field.kind === "stages") {
      (c as Record<string, unknown>)[field.key] = raw;
    } else {
      (c as Record<string, unknown>)[field.key] = raw[0].trim();
    }
  }
  return c;
}
