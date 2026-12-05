/**
 * How each raw source maps into the CRM: normalised identity fields,
 * the interaction it represents and the consent it carries.
 * Raw rows are never modified; everything here produces NEW values.
 */
import {
  normalizeAmount, normalizeDate, normalizeEmail, normalizeName, normalizePhone,
  normalizeYesNo, displayName, stripAccents,
} from "./normalize";
import type { NormRow, SourceName } from "./resolve";

export type RawRow = Record<string, string | null>;

export const SOURCES: { name: SourceName; table: string; idColumn: string; file: string; label: string }[] = [
  { name: "bookings", table: "source_bookings", idColumn: "booking_id", file: "source_bookings.csv", label: "Online bookings" },
  { name: "vet", table: "source_vet", idColumn: "visit_id", file: "source_vet.csv", label: "Vet clinic" },
  { name: "shop", table: "source_shop", idColumn: "ticket_id", file: "source_shop.csv", label: "Shop till" },
  { name: "adoptions", table: "source_adoptions", idColumn: "application_id", file: "source_adoptions.csv", label: "Adoption form" },
];

const cityNorm = (c: string | null | undefined) => {
  if (!c) return null;
  const v = stripAccents(c).trim().replace(/\s+/g, " ").toLowerCase();
  return v === "" ? null : v;
};
const cityDisplay = (c: string | null | undefined) => (c && c.trim() !== "" ? c.trim().replace(/\s+/g, " ") : null);

function contentKey(raw: RawRow, idColumn: string): string {
  return Object.keys(raw)
    .filter((k) => k !== idColumn && k !== "loaded_at")
    .sort()
    .map((k) => raw[k] ?? "")
    .join("␟");
}

export function toNormRow(source: SourceName, raw: RawRow): NormRow {
  const def = SOURCES.find((s) => s.name === source)!;
  const rowId = String(raw[def.idColumn]);
  const base = { source, rowId, key: `${source}:${rowId}`, contentKey: contentKey(raw, def.idColumn) };
  switch (source) {
    case "bookings":
      return { ...base, occurredAt: normalizeDate(raw.booked_at), email: normalizeEmail(raw.email), phone: normalizePhone(raw.phone),
        nameNorm: normalizeName(raw.owner_name), displayName: displayName(raw.owner_name), city: cityDisplay(raw.city), cityNorm: cityNorm(raw.city) };
    case "vet":
      return { ...base, occurredAt: normalizeDate(raw.visit_date), email: null, phone: normalizePhone(raw.mobile),
        nameNorm: normalizeName(raw.owner_full_name), displayName: displayName(raw.owner_full_name), city: cityDisplay(raw.city), cityNorm: cityNorm(raw.city) };
    case "shop":
      return { ...base, occurredAt: normalizeDate(raw.sold_at), email: normalizeEmail(raw.customer_email), phone: null,
        nameNorm: null, displayName: null, city: null, cityNorm: null };
    case "adoptions":
      return { ...base, occurredAt: normalizeDate(raw.submitted_on), email: normalizeEmail(raw.email), phone: normalizePhone(raw.phone),
        nameNorm: normalizeName(raw.applicant_name), displayName: displayName(raw.applicant_name), city: cityDisplay(raw.city), cityNorm: cityNorm(raw.city) };
  }
}

export interface InteractionDraft {
  occurred_at: string;
  type: string;
  service_line: "care" | "vet" | "retail" | "shelter";
  amount_eur: number | null;
  channel: string;
  detail: string | null;
  dog_name: string | null;
  dog_breed: string | null;
  microchip: string | null;
  next_due_at: string | null;
}

/** Returns null when the row has no usable date (it is still linked, and counted as a finding). */
export function toInteraction(source: SourceName, raw: RawRow): InteractionDraft | null {
  const n = toNormRow(source, raw);
  if (!n.occurredAt) return null;
  const dog = (v: string | null | undefined) => (v && v.trim() !== "" ? v.trim() : null);
  switch (source) {
    case "bookings":
      return { occurred_at: n.occurredAt, type: (raw.service ?? "booking").trim().toLowerCase(), service_line: "care",
        amount_eur: normalizeAmount(raw.price_eur), channel: "online_booking",
        detail: raw.service === "boarding" ? `${raw.nights} nights` : null,
        dog_name: dog(raw.dog_name), dog_breed: dog(raw.dog_breed), microchip: null, next_due_at: null };
    case "vet": {
      const due = normalizeDate(raw.next_due_date);
      return { occurred_at: n.occurredAt, type: "vet_visit", service_line: "vet", amount_eur: normalizeAmount(raw.amount_eur),
        channel: "clinic", detail: raw.treatment ?? null, dog_name: dog(raw.dog_name), dog_breed: null,
        microchip: dog(raw.microchip), next_due_at: due ? due.slice(0, 10) : null };
    }
    case "shop":
      return { occurred_at: n.occurredAt, type: "shop_purchase", service_line: "retail", amount_eur: normalizeAmount(raw.amount_eur),
        channel: "in_store", detail: `${raw.product} (${raw.category})`, dog_name: null, dog_breed: null, microchip: null, next_due_at: null };
    case "adoptions":
      return { occurred_at: n.occurredAt, type: "adoption_application", service_line: "shelter", amount_eur: null,
        channel: "web_form", detail: (raw.status ?? "").trim().toLowerCase() || null, dog_name: null, dog_breed: null,
        microchip: null, next_due_at: null };
  }
}

export interface ConsentDraft { channel: "email" | "sms"; status: "granted" | "denied"; captured_at: string; confirmed_at: string | null }

/** A blank answer is NOT consent and NOT a refusal: it produces no record. */
export function toConsents(source: SourceName, raw: RawRow): ConsentDraft[] {
  const n = toNormRow(source, raw);
  if (!n.occurredAt) return [];
  const out: ConsentDraft[] = [];
  const add = (channel: "email" | "sms", v: boolean | null, confirmed: string | null = null) => {
    if (v === null) return;
    out.push({ channel, status: v ? "granted" : "denied", captured_at: n.occurredAt!, confirmed_at: v ? confirmed : null });
  };
  switch (source) {
    case "bookings":
      add("email", normalizeYesNo(raw.marketing_email_opt_in));
      add("sms", normalizeYesNo(raw.sms_opt_in));
      break;
    case "vet":
      add("sms", normalizeYesNo(raw.sms_reminders_opt_in));
      break;
    case "adoptions": {
      const confirmed = normalizeYesNo(raw.opt_in_confirmed) ? new Date(new Date(n.occurredAt).getTime() + 86400000).toISOString() : null;
      add("email", normalizeYesNo(raw.newsletter_opt_in), confirmed);
      break;
    }
    case "shop":
      break; // the till never asks for consent
  }
  return out;
}
