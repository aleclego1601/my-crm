/**
 * The three raw sources and how one raw row becomes comparable (normalised) values.
 * The raw row itself is never changed: these functions only READ it.
 */
import {
  displayName,
  normalizeAmount,
  normalizeDate,
  normalizeDogName,
  normalizeEmail,
  normalizeName,
  normalizePhone,
  normalizeYesNo,
} from "./normalize";

export type SourceName = "source_grooming" | "source_daycare_hotel" | "source_web_lead";
export type RawRow = Record<string, string | null>;

export const SOURCES: { name: SourceName; idColumn: string; file: string; label: string; nameColumn: string }[] = [
  { name: "source_grooming", idColumn: "raw_grooming_id", file: "source_grooming.csv", label: "Grooming bookings", nameColumn: "client_name" },
  { name: "source_daycare_hotel", idColumn: "raw_stay_id", file: "source_daycare_hotel.csv", label: "Daycare & hotel stays", nameColumn: "owner_name" },
  { name: "source_web_lead", idColumn: "raw_lead_id", file: "source_web_lead.csv", label: "Website leads", nameColumn: "contact_name" },
];
export const SOURCE_BY_NAME = Object.fromEntries(SOURCES.map((s) => [s.name, s])) as Record<SourceName, (typeof SOURCES)[number]>;

/** Raw columns per source, in the order the spec lists them (plus our small additions at the end). */
export const RAW_COLUMNS: Record<SourceName, string[]> = {
  source_grooming: ["raw_grooming_id", "client_name", "phone", "email", "dog_name", "breed", "service_detail", "requested_at", "appointment_at", "amount_eur", "channel", "booking_status", "postal_code", "marketing_consent", "consent_channel"],
  source_daycare_hotel: ["raw_stay_id", "owner_name", "phone", "email", "dog_name", "breed", "stay_mode", "requested_at", "check_in_at", "check_out_at", "amount_eur", "channel", "booking_status", "postal_code", "marketing_consent", "consent_channel"],
  source_web_lead: ["raw_lead_id", "contact_name", "phone", "email", "dog_name", "interest_service", "postal_code", "submitted_at", "consent_given", "consent_channel"],
};

export type InteractionType = "lead" | "grooming" | "daycare" | "hotel";
export type InteractionStatus = "completed" | "scheduled" | "cancelled" | "no_show";
export type Channel = "web_form" | "reception_tpv" | "phone_whatsapp";
export type ConsentChannel = "email" | "whatsapp_sms" | "social_ads" | "none";

export interface NormRow {
  source: SourceName;
  rowId: string;
  fullName: string | null; // display version (accents kept, titles dropped)
  nameNorm: string | null;
  emailNorm: string | null;
  phoneNorm: string | null;
  dogName: string | null;
  dogNameNorm: string | null;
  breed: string | null;
  postalCode: string | null;
  /** when the row was created at the source: used to process rows oldest first */
  seenAt: string | null;
  interaction: {
    type: InteractionType;
    booked_at: string | null;
    occurred_at: string;
    ended_at: string | null;
    duration_units: number | null;
    status: InteractionStatus;
    amount_eur: number | null;
    channel: Channel | null;
    detail: string | null;
  } | null;
  consent: { consent_marketing: boolean; consent_channel: ConsentChannel; captured_at: string } | null;
}

const clean = (v: string | null | undefined) => (v == null || v.trim() === "" ? null : v.trim());

export function normalizeChannel(raw: string | null | undefined): Channel | null {
  const v = clean(raw)?.toLowerCase().replace(/[\s/-]+/g, "_");
  if (!v) return null;
  if (["web", "web_form", "website", "online"].includes(v)) return "web_form";
  if (["reception", "reception_tpv", "tpv", "desk", "pos"].includes(v)) return "reception_tpv";
  if (["phone", "whatsapp", "phone_whatsapp", "call", "wa"].includes(v)) return "phone_whatsapp";
  return null;
}

export function normalizeConsentChannel(raw: string | null | undefined): ConsentChannel | null {
  const v = clean(raw)?.toLowerCase().replace(/[\s/-]+/g, "_");
  if (!v) return null;
  if (["email", "e_mail", "mail"].includes(v)) return "email";
  if (["whatsapp", "sms", "whatsapp_sms", "sms_whatsapp", "phone"].includes(v)) return "whatsapp_sms";
  if (["social", "social_ads", "ads", "instagram", "facebook"].includes(v)) return "social_ads";
  if (["none", "no"].includes(v)) return "none";
  return null;
}

export function normalizeStatus(raw: string | null | undefined): InteractionStatus | null {
  const v = clean(raw)?.toLowerCase().replace(/[\s-]+/g, "_");
  if (!v) return null;
  if (["completed", "done", "finished"].includes(v)) return "completed";
  if (["scheduled", "booked", "confirmed", "pending"].includes(v)) return "scheduled";
  if (["cancelled", "canceled"].includes(v)) return "cancelled";
  if (["no_show", "noshow"].includes(v)) return "no_show";
  return null;
}

const DAY = 86_400_000;

/** Whole days between two instants (rounded), minimum 1. Hotel = nights, daycare = days. */
function durationUnits(mode: "daycare" | "hotel", start: string, end: string | null): number | null {
  if (!end) return mode === "daycare" ? 1 : null;
  const diff = (Date.parse(end) - Date.parse(start)) / DAY;
  if (mode === "hotel") return Math.max(1, Math.round(diff));
  // daycare: days attended (08:00 to 18:00 the same day = 1 day)
  return Math.max(1, Math.floor(diff) + 1);
}

/** If a booking has no status, infer it from its date against the reference date. */
function inferStatus(raw: string | null, occurredAt: string, referenceDate: string): InteractionStatus {
  return normalizeStatus(raw) ?? (occurredAt.slice(0, 10) > referenceDate ? "scheduled" : "completed");
}

function consentFrom(answer: string | null | undefined, channel: string | null | undefined, at: string | null): NormRow["consent"] {
  const yes = normalizeYesNo(answer);
  if (yes == null || !at) return null; // no answer = no consent event (we never assume)
  const ch = normalizeConsentChannel(channel);
  if (!yes) return { consent_marketing: false, consent_channel: "none", captured_at: at };
  return { consent_marketing: true, consent_channel: ch && ch !== "none" ? ch : "email", captured_at: at };
}

export function toNormRow(source: SourceName, r: RawRow, referenceDate: string): NormRow {
  const def = SOURCE_BY_NAME[source];
  const rawName = r[def.nameColumn];
  const base = {
    source,
    rowId: String(r[def.idColumn]),
    fullName: displayName(rawName),
    nameNorm: normalizeName(rawName),
    emailNorm: normalizeEmail(r.email),
    phoneNorm: normalizePhone(r.phone),
    dogName: clean(r.dog_name),
    dogNameNorm: normalizeDogName(r.dog_name),
    breed: clean(r.breed),
    postalCode: clean(r.postal_code)?.match(/^\d{5}$/)?.[0] ?? null,
  };

  if (source === "source_grooming") {
    const booked = normalizeDate(r.requested_at);
    const at = normalizeDate(r.appointment_at);
    return {
      ...base,
      seenAt: booked ?? at,
      interaction: at
        ? {
            type: "grooming",
            booked_at: booked,
            occurred_at: at,
            ended_at: null,
            duration_units: null,
            status: inferStatus(r.booking_status, at, referenceDate),
            amount_eur: normalizeAmount(r.amount_eur),
            channel: normalizeChannel(r.channel),
            detail: clean(r.service_detail),
          }
        : null,
      consent: consentFrom(r.marketing_consent, r.consent_channel, booked ?? at),
    };
  }

  if (source === "source_daycare_hotel") {
    const booked = normalizeDate(r.requested_at);
    const start = normalizeDate(r.check_in_at);
    const end = normalizeDate(r.check_out_at);
    const mode = clean(r.stay_mode)?.toLowerCase() === "hotel" ? "hotel" : "daycare";
    return {
      ...base,
      seenAt: booked ?? start,
      interaction: start
        ? {
            type: mode,
            booked_at: booked,
            occurred_at: start,
            ended_at: end,
            duration_units: durationUnits(mode, start, end),
            status: inferStatus(r.booking_status, end ?? start, referenceDate),
            amount_eur: normalizeAmount(r.amount_eur),
            channel: normalizeChannel(r.channel),
            detail: mode === "hotel" ? "Hotel stay" : "Daycare",
          }
        : null,
      consent: consentFrom(r.marketing_consent, r.consent_channel, booked ?? start),
    };
  }

  const submitted = normalizeDate(r.submitted_at);
  return {
    ...base,
    seenAt: submitted,
    interaction: submitted
      ? {
          type: "lead",
          booked_at: submitted,
          occurred_at: submitted,
          ended_at: null,
          duration_units: null,
          status: "completed",
          amount_eur: null,
          channel: "web_form",
          detail: clean(r.interest_service) ? `Interested in ${clean(r.interest_service)}` : "Website enquiry",
        }
      : null,
    consent: consentFrom(r.consent_given, r.consent_channel, submitted),
  };
}
