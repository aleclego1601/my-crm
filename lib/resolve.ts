/**
 * The identity rule. A PURE function: given one normalised raw row and what the CRM
 * already knows about each active person, it decides which person the row belongs to,
 * under which match_method and with which review_status. It never touches the database.
 *
 *   Step 1  exact_email / exact_phone   -> auto_linked
 *   Step 3  ...but the shared email/phone shows a clearly different holder
 *           (a different first name, e.g. a partner using the same phone) -> cross_check_review / needs_review
 *   Step 2  no email/phone match, but name_norm + dog_name_norm match -> probable_name_dog / needs_review
 *   Step 4  nothing matches -> new_person (a new person_id is minted)
 */
import type { NormRow } from "./sources";

export type MatchMethod = "exact_email" | "exact_phone" | "probable_name_dog" | "cross_check_review" | "new_person";
export type ReviewStatus = "auto_linked" | "needs_review" | "confirmed_match" | "separated_cross_data";

/** What the CRM knows about one ACTIVE person (merged persons are never candidates). */
export interface KnownPerson {
  personId: string;
  emails: Set<string>;
  phones: Set<string>;
  names: Set<string>; // name_norm of the person and of every confirmed row linked to them
  dogs: Set<string>; // dog_name_norm of their dogs
}

export type Decision =
  | { kind: "link"; personId: string; method: "exact_email" | "exact_phone"; status: "auto_linked"; note: string }
  | { kind: "link"; personId: string; method: "cross_check_review"; status: "needs_review"; note: string }
  | { kind: "new"; method: "probable_name_dog"; status: "needs_review"; candidateId: string; note: string }
  | { kind: "new"; method: "new_person"; status: "auto_linked"; note: string };

const firstName = (n: string) => n.split(" ")[0];

/** Same holder if any known name shares the first name (covers "Lucia" vs "Lucia Romero Gil"). */
export function sameHolder(p: KnownPerson, nameNorm: string | null): boolean {
  if (!nameNorm || p.names.size === 0) return true; // nothing to contradict
  return [...p.names].some((n) => firstName(n) === firstName(nameNorm));
}

export function resolveRow(row: NormRow, people: KnownPerson[]): Decision {
  // ---- Step 1: exact email, then exact phone, against active persons ----
  let method: "exact_email" | "exact_phone" | null = null;
  let matches: KnownPerson[] = [];
  if (row.emailNorm) {
    matches = people.filter((p) => p.emails.has(row.emailNorm!));
    if (matches.length) method = "exact_email";
  }
  if (!matches.length && row.phoneNorm) {
    matches = people.filter((p) => p.phones.has(row.phoneNorm!));
    if (matches.length) method = "exact_phone";
  }

  if (matches.length && method) {
    // a shared phone can already belong to two separated people (a couple): pick the one whose name fits
    const fitting = matches.find((p) => sameHolder(p, row.nameNorm));
    if (fitting) {
      const value = method === "exact_email" ? row.emailNorm : row.phoneNorm;
      return { kind: "link", personId: fitting.personId, method, status: "auto_linked", note: `${method === "exact_email" ? "Email" : "Phone"} ${value} already belongs to ${fitting.personId}.` };
    }
    // ---- Step 3: same email/phone, but a clearly different holder ----
    const p = matches[0];
    const dogKnown = row.dogNameNorm ? p.dogs.has(row.dogNameNorm) : false;
    return {
      kind: "link",
      personId: p.personId,
      method: "cross_check_review",
      status: "needs_review",
      note: `Shares ${method === "exact_email" ? "email" : "phone"} with ${p.personId}, but the name "${row.nameNorm}" is not theirs${
        row.dogNameNorm ? (dogKnown ? ` (same dog "${row.dogNameNorm}")` : ` and the dog "${row.dogNameNorm}" is not one of theirs`) : ""
      }. Linked provisionally: confirm it, or separate it into its own person.`,
    };
  }

  // ---- Step 2: probable match on name + dog name (never automatic) ----
  if (row.nameNorm && row.dogNameNorm) {
    const cand = people.find((p) => p.names.has(row.nameNorm!) && p.dogs.has(row.dogNameNorm!));
    if (cand) {
      return {
        kind: "new",
        method: "probable_name_dog",
        status: "needs_review",
        candidateId: cand.personId,
        note: `Same name "${row.nameNorm}" and same dog "${row.dogNameNorm}" as ${cand.personId}, but a different email and phone. Kept as a separate person until a human confirms.`,
      };
    }
  }

  // ---- Step 4: a new person ----
  return { kind: "new", method: "new_person", status: "auto_linked", note: "No email, phone or name + dog match: a new person_id was minted." };
}
