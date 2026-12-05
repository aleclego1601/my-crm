export const eur = (n: number | string | null | undefined) =>
  n == null ? "—" : new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 2 }).format(Number(n));

export const num = (n: number | string | null | undefined) => (n == null ? "—" : new Intl.NumberFormat("en-IE").format(Number(n)));

export const pct = (part: number, total: number) => (total ? `${((100 * part) / total).toFixed(1)}%` : "—");

export const date = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "—";

export const WEEKDAYS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const LIFECYCLE_LABEL: Record<string, string> = {
  prospect: "Prospect",
  new_customer: "New customer",
  repeat: "Repeat",
  lapsed: "Lapsed",
};

export const SOURCE_LABEL: Record<string, string> = {
  bookings: "Online bookings",
  vet: "Vet clinic",
  shop: "Shop till",
  adoptions: "Adoption form",
};

export const METHOD_LABEL: Record<string, string> = {
  email_exact: "Pass 1 · same email",
  new_contact_email: "Pass 1 · new email, new contact",
  phone_exact: "Pass 2 · same phone (no email)",
  phone_after_merge: "Pass 3 · phone, after merge",
  new_contact_review: "Pass 4 · name + city, sent to review",
  new_contact: "Pass 5 · nothing matched",
};
