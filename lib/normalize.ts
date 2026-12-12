/**
 * Normalisation functions.
 *
 * Rules (from the technical guide, phase 5):
 * - Pure functions: same input, same output, no database access.
 * - Return null when the input is unusable. Never guess, never "fix" silently.
 * - The original value always stays untouched in the source table.
 *   These functions only produce the comparable value used by the golden record.
 */

const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;

/**
 * Email: trim + lowercase.
 * Decision: we do NOT strip dots or "+tags" (e.g. ana+promo@example.com).
 * Only Gmail treats those as the same mailbox, and guessing the provider
 * would merge people we cannot prove are the same. Those cases show up as
 * separate contacts and are documented as a known limitation.
 */
export function normalizeEmail(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const v = raw.trim().toLowerCase();
  if (v === "") return null;
  if (!EMAIL_RE.test(v)) return null;
  return v;
}

/**
 * Spanish phone numbers -> E.164 form "+34XXXXXXXXX".
 * Accepts spaces, dashes, dots, brackets, and the prefixes +34 / 0034 / 34.
 * Only mobiles (6, 7) and landlines (8, 9) with 9 digits are accepted.
 * Anything else returns null (we do not pad or trim digits).
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  // Only digits, +, spaces, dashes, dots and brackets are allowed in a phone.
  if (!/^[\d\s+().-]+$/.test(trimmed)) return null;
  let digits = trimmed.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("34")) digits = digits.slice(2);
  if (!/^[6789]\d{8}$/.test(digits)) return null;
  return `+34${digits}`;
}

/** Removes accents: "MARÍA LÓPEZ" -> "MARIA LOPEZ". */
export function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/**
 * Name for COMPARISON only: trim, collapse spaces, lowercase, strip accents.
 * Returns null when the field does not contain a name
 * (e.g. a phone number typed into the name field).
 */
const TITLES = /^(sr|sra|srta|dr|dra|d|dna|don|dona|mr|mrs|ms)\.?\s+/;

export function normalizeName(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  let v = stripAccents(raw).trim().replace(/\s+/g, " ").toLowerCase();
  // drop courtesy titles: "Sra. Lucía Romero" -> "lucia romero"
  while (TITLES.test(v)) v = v.replace(TITLES, "");
  if (v === "") return null;
  if (/\d/.test(v)) return null; // digits in a name = wrong field
  if (!/^[a-z' -]+$/.test(v)) return null;
  return v;
}

/** Dog name for comparison: same rules as a person's name, without titles. */
export function normalizeDogName(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const v = stripAccents(raw).trim().replace(/\s+/g, " ").toLowerCase();
  if (v === "" || /\d/.test(v) || !/^[a-z' -]+$/.test(v)) return null;
  return v;
}

/** Name for DISPLAY: keeps accents, drops titles, fixes casing and spacing. */
export function displayName(raw: string | null | undefined): string | null {
  if (normalizeName(raw) == null) return null;
  return raw!
    .trim()
    .replace(/^((sr|sra|srta|dr|dra|don|doña|dña)\.?\s+)+/i, "")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .split(" ")
    .map((w) => w.charAt(0).toLocaleUpperCase("es") + w.slice(1))
    .join(" ");
}

/** Splits a display name into first name and the rest. */
export function splitName(display: string | null): { first: string | null; last: string | null } {
  if (!display) return { first: null, last: null };
  const [first, ...rest] = display.split(" ");
  return { first, last: rest.length ? rest.join(" ") : null };
}

function isValidDate(y: number, m: number, d: number): boolean {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Dates arrive as "yyyy-mm-dd", "yyyy-mm-dd HH:MM" or "dd/mm/yyyy".
 * Returns an ISO string (UTC) or null. "31/02/2025" is null, not March 3rd.
 */
export function normalizeDate(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const v = raw.trim();
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?Z?)?)?$/);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!isValidDate(y, mo, d)) return null;
    const hh = m[4] ? Number(m[4]) : 12;
    const mm = m[5] ? Number(m[5]) : 0;
    if (hh > 23 || mm > 59) return null;
    return new Date(Date.UTC(y, mo - 1, d, hh, mm)).toISOString();
  }
  m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2}))?$/);
  if (m) {
    const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!isValidDate(y, mo, d)) return null;
    const hh = m[4] ? Number(m[4]) : 12;
    const mm = m[5] ? Number(m[5]) : 0;
    if (hh > 23 || mm > 59) return null;
    return new Date(Date.UTC(y, mo - 1, d, hh, mm)).toISOString();
  }
  return null;
}

/** Money: "45", "45.50", "45,50" -> number. Anything else -> null. */
export function normalizeAmount(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const v = raw.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  return Number(v);
}

/** yes / no / blank -> true / false / null */
export function normalizeYesNo(raw: string | null | undefined): boolean | null {
  if (raw == null) return null;
  const v = raw.trim().toLowerCase();
  if (["yes", "y", "true", "1", "si", "sí"].includes(v)) return true;
  if (["no", "n", "false", "0"].includes(v)) return false;
  return null;
}
