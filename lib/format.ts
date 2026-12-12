/**
 * Times are stored as the wall-clock time the business typed (Madrid), written as UTC,
 * so they are always displayed in UTC to show exactly what was typed.
 */
export const eur = (v: number | string | null | undefined) =>
  v == null ? "—" : new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(Number(v));

export const num = (v: number | string | null | undefined) => (v == null ? "—" : new Intl.NumberFormat("en-GB").format(Number(v)));

export const pct = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : "—");

/** 12 Dec 2026 */
export const date = (v: string | null | undefined) =>
  v ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(v)) : "—";

/** 12 Dec 2026, 09:30 */
export const dateTime = (v: string | null | undefined) =>
  v ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).format(new Date(v)) : "—";

export const LIFECYCLE_LABEL: Record<string, string> = { prospect: "Prospect", first_time: "First-time", repeat: "Repeat", lapsed: "Lapsed" };
export const LIFECYCLE_ORDER = ["prospect", "first_time", "repeat", "lapsed"];

export const TYPE_LABEL: Record<string, string> = { lead: "Lead", grooming: "Grooming", daycare: "Daycare", hotel: "Hotel" };
export const TYPE_ICON: Record<string, string> = { lead: "📝", grooming: "✂️", daycare: "🎾", hotel: "🏨" };
export const STATUS_LABEL: Record<string, string> = { completed: "Completed", scheduled: "Scheduled", cancelled: "Cancelled", no_show: "No-show" };
export const CHANNEL_LABEL: Record<string, string> = { web_form: "Web form", reception_tpv: "Reception / POS", phone_whatsapp: "Phone / WhatsApp" };
export const CONSENT_CHANNEL_LABEL: Record<string, string> = { email: "Email", whatsapp_sms: "WhatsApp / SMS", social_ads: "Social ads", none: "None" };

export const METHOD_LABEL: Record<string, string> = {
  exact_email: "Exact email",
  exact_phone: "Exact phone",
  probable_name_dog: "Probable: name + dog",
  cross_check_review: "Cross-check: shared contact",
  new_person: "New person",
};
export const REVIEW_LABEL: Record<string, string> = {
  auto_linked: "Auto-linked",
  needs_review: "Needs review",
  confirmed_match: "Confirmed match",
  separated_cross_data: "Separated",
};
export const SOURCE_LABEL: Record<string, string> = {
  source_grooming: "Grooming",
  source_daycare_hotel: "Daycare & hotel",
  source_web_lead: "Web lead",
  manual: "Added in the CRM",
};

/** "1 day", "4 nights" */
export const units = (type: string, n: number | null | undefined) =>
  n ? `${n} ${type === "hotel" ? (n === 1 ? "night" : "nights") : n === 1 ? "day" : "days"}` : "—";
