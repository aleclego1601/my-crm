/**
 * Synthetic data generator for the Barkwell Canine Care CRM.
 *
 * Everything here is INVENTED. Names are random combinations, emails use the
 * reserved domains example.com / example.org / example.net (RFC 2606), phone
 * numbers are random digits and microchips are random numbers.
 *
 * The generator is deterministic (seeded), so running it twice produces the
 * exact same files. It writes:
 *   data/source_bookings.csv      online booking platform (boarding, grooming, daycare)
 *   data/source_vet.csv           veterinary clinic software (NO email at all)
 *   data/source_shop.csv          shop till tickets (email only: no name, no phone)
 *   data/source_adoptions.csv     shelter adoption web form
 *   data/shelter_dogs.csv         shelter dogs (business data, not a person source)
 *   data/ground_truth/row_truth.csv   which invented person each source row really is
 *   data/ground_truth/DEFECTS.md      every defect injected, with exact counts
 *
 * Run: npm run generate
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// ---------- deterministic random ----------
let seed = 20261204;
function rand(): number {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];
const chance = (p: number) => rand() < p;
function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ---------- reference date ----------
const REF = new Date(Date.UTC(2026, 10, 30)); // data extracted on 2026-11-30
const DAY = 86400000;
const daysAgo = (n: number) => new Date(REF.getTime() - n * DAY);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const dmy = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
const between = (a: Date, b: Date) => new Date(a.getTime() + rand() * (b.getTime() - a.getTime()));
const START = new Date(Date.UTC(2023, 0, 9));

// ---------- vocabularies ----------
const FIRST = [
  "María", "Lucía", "Carmen", "Paula", "Laura", "Marta", "Sara", "Elena", "Ana", "Irene",
  "Claudia", "Andrea", "Nuria", "Cristina", "Beatriz", "Raquel", "Sofía", "Julia", "Alba", "Inés",
  "Javier", "Daniel", "Pablo", "Alejandro", "David", "Sergio", "Carlos", "Jorge", "Adrián", "Álvaro",
  "Diego", "Rubén", "Iván", "Hugo", "Mario", "Víctor", "Raúl", "Óscar", "Andrés", "Gonzalo",
  "Rocío", "Noelia", "Patricia", "Silvia", "Teresa", "Miguel", "Ángel", "Íñigo", "Martín", "Lorena",
] as const;
const LAST = [
  "García", "Fernández", "González", "Rodríguez", "López", "Martínez", "Sánchez", "Pérez", "Gómez", "Martín",
  "Jiménez", "Ruiz", "Hernández", "Díaz", "Moreno", "Muñoz", "Álvarez", "Romero", "Alonso", "Gutiérrez",
  "Navarro", "Torres", "Domínguez", "Vázquez", "Ramos", "Gil", "Ramírez", "Serrano", "Blanco", "Molina",
  "Morales", "Suárez", "Ortega", "Delgado", "Castro", "Ortiz", "Rubio", "Marín", "Sanz", "Núñez",
] as const;
const CITIES = ["Madrid", "Alcobendas", "Pozuelo de Alarcón", "Las Rozas", "Getafe", "Leganés", "Majadahonda"] as const;
const DOMAINS = ["example.com", "example.org", "example.net"] as const;
const DOG_NAMES = [
  "Luna", "Coco", "Toby", "Lola", "Rocky", "Nala", "Bruno", "Kira", "Max", "Duna",
  "Thor", "Canela", "Simba", "Mia", "Chispa", "Leo", "Trufa", "Golfo", "Nube", "Zeus",
  "Pipa", "Kiko", "Bimba", "Odín", "Lía", "Turrón", "Maya", "Rufo", "Frida", "Bobby",
] as const;
const BREEDS: { breed: string; size: "small" | "medium" | "large" }[] = [
  { breed: "Labrador Retriever", size: "large" }, { breed: "Golden Retriever", size: "large" },
  { breed: "German Shepherd", size: "large" }, { breed: "Border Collie", size: "medium" },
  { breed: "French Bulldog", size: "small" }, { breed: "Chihuahua", size: "small" },
  { breed: "Yorkshire Terrier", size: "small" }, { breed: "Beagle", size: "medium" },
  { breed: "Spanish Water Dog", size: "medium" }, { breed: "Poodle", size: "medium" },
  { breed: "Dachshund", size: "small" }, { breed: "Mixed breed", size: "medium" },
  { breed: "Galgo Español", size: "large" }, { breed: "Shih Tzu", size: "small" },
];
const GROOM_PRICE = { small: 32, medium: 45, large: 60 };

// ---------- model of a true (invented) person ----------
type Profile =
  | "full" | "care_vet" | "care_shop" | "care_only"
  | "vet_only" | "vet_shop" | "shop_only" | "adoption_only";

interface Dog { name: string; breed: string; size: "small" | "medium" | "large"; microchip: string }
interface Person {
  pid: string;
  first: string;
  last: string; // two surnames
  email: string | null;
  altEmail: string | null; // defect D5
  phone: string;
  vetPhone: string; // equals phone unless defect D9
  city: string;
  dogs: Dog[];
  profile: Profile;
  activity: "active" | "lapsed" | "new";
  start: Date;
  end: Date;
  groomWeekday: number | null;
  emailOptIn: boolean;
  smsOptIn: boolean;
  withdraws: boolean;
  vetSmsOptIn: boolean;
  adopter: "no" | "applicant" | "adopter";
}

const usedEmails = new Set<string>();
const usedPhones = new Set<string>();
const usedChips = new Set<string>();
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function makeEmail(first: string, last: string): string {
  const l1 = plain(last.split(" ")[0]);
  const f = plain(first);
  const patterns = [`${f}.${l1}`, `${f}${l1}`, `${f[0]}${l1}`, `${f}_${l1}`, `${f}.${l1}${int(1, 99)}`];
  for (let i = 0; i < 50; i++) {
    const local = i < patterns.length ? patterns[i] : `${f}.${l1}${int(100, 999)}`;
    const e = `${local}@${pick(DOMAINS)}`;
    if (!usedEmails.has(e)) { usedEmails.add(e); return e; }
  }
  throw new Error("email space exhausted");
}
function makePhone(): string {
  for (;;) {
    const p = `6${int(0, 9)}${String(int(0, 9999999)).padStart(7, "0")}`;
    if (!usedPhones.has(p)) { usedPhones.add(p); return p; }
  }
}
function makeChip(): string {
  for (;;) {
    const c = `724098${String(int(0, 999999999)).padStart(9, "0")}`;
    if (!usedChips.has(c)) { usedChips.add(c); return c; }
  }
}
function makeDogs(): Dog[] {
  const n = chance(0.22) ? 2 : 1;
  const names = shuffle([...DOG_NAMES]).slice(0, n);
  return names.map((name) => { const b = pick(BREEDS); return { name, breed: b.breed, size: b.size, microchip: makeChip() }; });
}

const PROFILE_COUNTS: [Profile, number][] = [
  ["full", 70], ["care_vet", 52], ["care_shop", 40], ["care_only", 68],
  ["vet_only", 45], ["vet_shop", 12], ["shop_only", 45], ["adoption_only", 40],
];

const people: Person[] = [];
let pidN = 1;
for (const [profile, n] of PROFILE_COUNTS) {
  for (let i = 0; i < n; i++) {
    const first = pick(FIRST);
    const last = `${pick(LAST)} ${pick(LAST)}`;
    const hasEmail = profile !== "vet_only" && profile !== "vet_shop" ? true : false;
    const activityRoll = rand();
    const activity: Person["activity"] =
      profile === "adoption_only" ? "active" : activityRoll < 0.24 ? "lapsed" : activityRoll < 0.33 ? "new" : "active";
    let start: Date, end: Date;
    if (activity === "new") {
      start = daysAgo(int(25, 70)); end = start;
    } else if (activity === "lapsed") {
      start = between(START, new Date(Date.UTC(2024, 9, 1)));
      end = between(new Date(Math.max(start.getTime(), Date.UTC(2024, 0, 1))), new Date(Date.UTC(2025, 9, 15)));
    } else {
      start = between(START, daysAgo(120));
      end = daysAgo(int(1, 200));
    }
    const phone = makePhone();
    people.push({
      pid: `P${String(pidN++).padStart(4, "0")}`,
      first, last,
      email: hasEmail ? makeEmail(first, last) : profile === "vet_shop" ? makeEmail(first, last) : null,
      altEmail: null,
      phone, vetPhone: phone,
      city: pick(CITIES),
      dogs: makeDogs(),
      profile, activity, start, end,
      groomWeekday: chance(0.45) ? int(1, 5) : null,
      emailOptIn: chance(0.62),
      smsOptIn: chance(0.38),
      withdraws: false,
      vetSmsOptIn: chance(0.7),
      adopter: "no",
    });
  }
}
// vet_shop people DO have an email, but only the shop sees it; the vet only sees the phone.

// adoption side: 40 adoption-only prospects + 30 existing customers who also applied
const adoptionOnly = people.filter((p) => p.profile === "adoption_only");
const customerApplicants = shuffle(people.filter((p) => ["full", "care_vet", "care_shop", "care_only"].includes(p.profile) && p.activity === "active")).slice(0, 30);
for (const p of adoptionOnly) p.adopter = "applicant";
for (const p of customerApplicants) p.adopter = "applicant";
// 22 of the customer applicants actually adopted (they then started using our services)
for (const p of customerApplicants.slice(0, 22)) p.adopter = "adopter";
// 6 adoption-only prospects adopted recently and have not bought anything yet
for (const p of adoptionOnly.slice(0, 6)) p.adopter = "adopter";

// ---------- defect bookkeeping ----------
const defects: Record<string, number> = {};
const bump = (k: string, n = 1) => { defects[k] = (defects[k] ?? 0) + n; };

// D5: 12 people book with a second email but the same phone
const careFolks = people.filter((p) => p.profile.startsWith("care") || p.profile === "full");
const d5 = shuffle([...careFolks]).filter((p) => p.activity === "active").slice(0, 12);
for (const p of d5) p.altEmail = makeEmail(p.first, p.last.split(" ").reverse().join(" "));
// D9: 10 people changed phone; the vet only has the new one
const d9 = shuffle(people.filter((p) => (p.profile === "full" || p.profile === "care_vet") && !d5.includes(p))).slice(0, 10);
for (const p of d9) p.vetPhone = makePhone();
// D13: 8 people opted in and later withdrew email consent
const d13 = shuffle(careFolks.filter((p) => p.emailOptIn && p.activity !== "new" && !d5.includes(p))).slice(0, 8);
for (const p of d13) p.withdraws = true;
// D17: 2 namesakes: a vet-only person with exactly the same name and city as a care customer (different humans)
const vetOnly = people.filter((p) => p.profile === "vet_only");
const namesakeTargets = shuffle(people.filter((p) => p.profile === "care_vet" && !d9.includes(p))).slice(0, 2);
namesakeTargets.forEach((t, i) => { vetOnly[i].first = t.first; vetOnly[i].last = t.last; vetOnly[i].city = t.city; });
bump("D17 namesakes (same name + city, different people)", 2);

// ---------- variant writers (the "messy" part) ----------
function messyName(p: Person): string {
  const full = `${p.first} ${p.last}`;
  const r = rand();
  if (r < 0.12) { bump("D2 name variants (UPPERCASE)"); return full.toUpperCase(); }
  if (r < 0.22) { bump("D2 name variants (accents removed)"); return full.normalize("NFD").replace(/[̀-ͯ]/g, ""); }
  if (r < 0.30) { bump("D2 name variants (double spaces / trailing space)"); return `${p.first}  ${p.last} `; }
  if (r < 0.36) { bump("D2 name variants (lowercase)"); return full.toLowerCase(); }
  return full;
}
function messyEmail(e: string): string {
  const r = rand();
  if (r < 0.10) { bump("D1 email variants (mixed case)"); return e.charAt(0).toUpperCase() + e.slice(1).replace(/@(.)/, (_m, c: string) => "@" + c.toUpperCase()); }
  if (r < 0.16) { bump("D1 email variants (UPPERCASE)"); return e.toUpperCase(); }
  if (r < 0.24) { bump("D1 email variants (leading/trailing spaces)"); return `  ${e} `; }
  return e;
}
function messyPhone(p: string): string {
  const f = int(0, 5);
  bump(`D3 phone formats (format ${f})`);
  switch (f) {
    case 0: return p;
    case 1: return `+34 ${p.slice(0, 3)} ${p.slice(3, 6)} ${p.slice(6)}`;
    case 2: return `${p.slice(0, 3)}-${p.slice(3, 6)}-${p.slice(6)}`;
    case 3: return `(+34) ${p.slice(0, 3)} ${p.slice(3, 5)} ${p.slice(5, 7)} ${p.slice(7)}`;
    case 4: return `0034${p}`;
    default: return `${p.slice(0, 3)} ${p.slice(3, 5)} ${p.slice(5, 7)} ${p.slice(7)}`;
  }
}
function datesFor(p: Person, n: number): Date[] {
  if (p.activity === "new") return [p.start];
  const out: Date[] = [];
  for (let i = 0; i < n; i++) out.push(between(p.start, p.end));
  out.sort((a, b) => a.getTime() - b.getTime());
  out[0] = p.start;
  if (n > 1) out[n - 1] = p.end;
  return out;
}
function onWeekday(d: Date, wd: number): Date {
  const diff = (wd - d.getUTCDay() + 7) % 7;
  const nd = new Date(d.getTime() + diff * DAY);
  return nd > REF ? new Date(nd.getTime() - 7 * DAY) : nd;
}

// ---------- rows ----------
type Row = Record<string, string>;
const truth: { source: string; row_id: string; person_id: string; note: string }[] = [];
const bookings: Row[] = [];
const vet: Row[] = [];
const shop: Row[] = [];
const adoptions: Row[] = [];

let bId = 10001, vId = 50001, tId = 80001, aId = 3001;

// Bookings
const d5Used = new Set<string>();
const bookingContent = new Set<string>();
for (const p of people.filter((x) => ["full", "care_vet", "care_shop", "care_only"].includes(x.profile))) {
  const n = p.activity === "new" ? 1 : int(1, 7);
  const dates = datesFor(p, n);
  dates.forEach((d, i) => {
    const dog = pick(p.dogs);
    const svcRoll = rand();
    const service = p.groomWeekday != null && svcRoll < 0.6 ? "grooming" : svcRoll < 0.45 ? "boarding" : svcRoll < 0.8 ? "grooming" : "daycare";
    let when = service === "grooming" && p.groomWeekday != null ? onWeekday(d, p.groomWeekday) : d;
    // never produce an accidental exact duplicate: only D8 creates those, on purpose
    while (bookingContent.has(`${p.pid}|${iso(when)}|${service}|${dog.name}`)) when = new Date(when.getTime() - 7 * DAY);
    bookingContent.add(`${p.pid}|${iso(when)}|${service}|${dog.name}`);
    const nights = service === "boarding" ? int(1, 10) : 0;
    const price = service === "boarding" ? nights * 34 : service === "grooming" ? GROOM_PRICE[dog.size] : 24;
    const useAlt = p.altEmail != null && i === dates.length - 1 && dates.length > 1; // most recent booking with the other email
    if (useAlt) d5Used.add(p.pid);
    let email = messyEmail(useAlt ? p.altEmail! : p.email!);
    let phone = messyPhone(p.phone);
    let name = messyName(p);
    let note = useAlt ? "D5 second email, same phone" : "";
    // later bookings carry the consent answer given at that time
    const optIn = p.withdraws && i === dates.length - 1 && dates.length > 1 ? "no" : p.emailOptIn ? "yes" : chance(0.5) ? "no" : "";
    if (p.withdraws && i === dates.length - 1 && dates.length > 1) { bump("D13 consent withdrawn on a later booking"); note = "D13 consent withdrawn"; }
    if (!useAlt && chance(0.045) && i > 0) { email = ""; bump("D6 empty email in bookings"); note = "D6 empty email"; }
    else if (!useAlt && chance(0.02)) {
      const bad = pick([p.email!.split("@")[0] + "@", "n/a", p.email!.replace(/\.(com|org|net)$/, "")]);
      email = bad; bump("D10 malformed email"); note = "D10 malformed email";
    }
    if (!useAlt && chance(0.018) && email.trim() !== "") { name = phone; phone = ""; bump("D7 phone typed into name field"); note = "D7 phone in name field"; }
    const row: Row = {
      booking_id: `BK-${bId++}`,
      owner_name: name,
      email,
      phone,
      city: p.city,
      dog_name: dog.name,
      dog_breed: dog.breed,
      service,
      booked_at: iso(when),
      nights: String(nights),
      price_eur: price.toFixed(2),
      marketing_email_opt_in: optIn,
      sms_opt_in: p.smsOptIn ? "yes" : "no",
    };
    bookings.push(row);
    truth.push({ source: "bookings", row_id: row.booking_id, person_id: p.pid, note });
  });
}

// Vet clinic (no email column at all)
const TREATMENTS = [
  { t: "General check-up", eur: 42 }, { t: "Annual vaccination", eur: 55 }, { t: "Rabies vaccination", eur: 38 },
  { t: "Deworming", eur: 24 }, { t: "Dental cleaning", eur: 180 }, { t: "Dermatology consult", eur: 65 },
  { t: "Minor surgery", eur: 320 }, { t: "Blood test", eur: 75 },
];
for (const p of people.filter((x) => ["full", "care_vet", "vet_only", "vet_shop"].includes(x.profile))) {
  const n = p.activity === "new" ? 1 : int(1, 5);
  const dates = datesFor(p, n).map((d) => ({ d, forceVacc: false }));
  // some active clients had their annual vaccination 11-12 months ago: they are due now
  if (p.activity === "active" && chance(0.3)) { dates.push({ d: daysAgo(int(320, 362)), forceVacc: true }); bump("vaccinations due within ~45 days (people)"); }
  dates.forEach(({ d, forceVacc }) => {
    const dog = pick(p.dogs);
    const tr = forceVacc ? TREATMENTS[1] : pick(TREATMENTS);
    const isVacc = tr.t.includes("vaccination");
    const next = isVacc ? new Date(d.getTime() + 365 * DAY) : null;
    let phone = messyPhone(p.vetPhone);
    let note = p.vetPhone !== p.phone ? "D9 phone changed, vet has only the new number" : "";
    if (chance(0.012)) { phone = String(int(1000, 99999)); bump("D11 invalid phone in vet"); note = "D11 invalid phone"; }
    let visit = dmy(d);
    if (chance(0.006)) { visit = `31/02/${d.getUTCFullYear()}`; bump("D16 impossible date in vet"); note = "D16 impossible date"; }
    const row: Row = {
      visit_id: `VET-${vId++}`,
      owner_full_name: messyName(p),
      mobile: phone,
      city: p.city,
      dog_name: dog.name,
      microchip: dog.microchip,
      treatment: tr.t,
      visit_date: visit,
      amount_eur: tr.eur.toFixed(2).replace(".", ","), // D15 comma decimals
      next_due_date: next ? dmy(next) : "",
      sms_reminders_opt_in: p.vetSmsOptIn ? "yes" : "no",
    };
    vet.push(row);
    truth.push({ source: "vet", row_id: row.visit_id, person_id: p.pid, note });
  });
}
bump("D15 vet amounts use a comma decimal separator", vet.length);
bump("D9 people whose vet phone differs from their booking phone", d9.length);

// Shop till (email only)
const PRODUCTS = [
  { p: "Grain-free dry food 12kg", c: "food", eur: 64.9 }, { p: "Puppy food 3kg", c: "food", eur: 27.5 },
  { p: "Wet food pack x12", c: "food", eur: 21.0 }, { p: "Leather leash", c: "accessories", eur: 24.9 },
  { p: "Orthopedic bed", c: "accessories", eur: 79.0 }, { p: "Anti-pull harness", c: "accessories", eur: 34.5 },
  { p: "Oatmeal shampoo", c: "hygiene", eur: 12.9 }, { p: "Dental sticks x28", c: "hygiene", eur: 9.95 },
  { p: "Flea & tick pipettes", c: "health", eur: 29.9 }, { p: "Rope toy", c: "toys", eur: 7.5 },
  { p: "Treat-dispensing ball", c: "toys", eur: 14.9 },
];
const plusTagPeople = new Set<string>();
for (const p of people.filter((x) => ["full", "care_shop", "shop_only", "vet_shop"].includes(x.profile))) {
  const n = p.activity === "new" ? 1 : int(1, 5);
  const dates = datesFor(p, n);
  dates.forEach((d, i) => {
    const item = pick(PRODUCTS);
    let email = messyEmail(p.email!);
    let note = "";
    if (i === 0 && n >= 2 && plusTagPeople.size < 5 && p.profile === "full" && chance(0.25)) {
      email = p.email!.replace("@", "+shop@");
      plusTagPeople.add(p.pid);
      bump("D12 email with +tag (not merged by design)");
      note = "D12 +tag email";
    }
    if (p.profile === "vet_shop") note = "D14 person known to vet by phone and to shop by email only";
    const hh = int(10, 20), mm = int(0, 59);
    const row: Row = {
      ticket_id: `TK-${tId++}`,
      customer_email: email,
      sold_at: `${iso(d)} ${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
      product: item.p,
      category: item.c,
      amount_eur: item.eur.toFixed(2),
    };
    shop.push(row);
    truth.push({ source: "shop", row_id: row.ticket_id, person_id: p.pid, note });
  });
}
bump("D14 people the vet knows by phone and the shop by email (no shared key)", people.filter((p) => p.profile === "vet_shop").length);

// Shelter dogs + adoption applications
const shelterDogs: Row[] = [];
for (let i = 1; i <= 48; i++) {
  const b = pick(BREEDS);
  shelterDogs.push({
    shelter_dog_id: `SH-${String(i).padStart(3, "0")}`,
    name: pick(DOG_NAMES),
    breed: b.breed,
    size: b.size,
    sex: pick(["female", "male"]),
    age_years: String(int(1, 11)),
    intake_date: iso(between(new Date(Date.UTC(2024, 0, 1)), daysAgo(20))),
    status: "available",
  });
}
let dogIdx = 0;
const applicants = people.filter((p) => p.adopter !== "no");
for (const p of applicants) {
  const dog = shelterDogs[dogIdx++ % shelterDogs.length];
  const isAdopter = p.adopter === "adopter";
  // customers applied a while ago; adoption-only prospects applied recently
  const submitted = p.profile === "adoption_only" ? daysAgo(int(5, 300)) : between(p.start, p.end);
  const status = isAdopter ? "adopted" : pick(["submitted", "in_review", "rejected", "withdrawn"]);
  if (isAdopter) { dog.status = "adopted"; }
  else if (status === "in_review" && dog.status === "available") dog.status = "reserved";
  const optIn = chance(0.7);
  const row: Row = {
    application_id: `ADP-${aId++}`,
    applicant_name: messyName(p),
    email: messyEmail(p.email!),
    phone: messyPhone(p.phone),
    city: p.city,
    shelter_dog_id: dog.shelter_dog_id,
    submitted_on: dmy(submitted),
    status,
    newsletter_opt_in: optIn ? "yes" : "no",
    opt_in_confirmed: optIn && chance(0.8) ? "yes" : "no", // double opt-in click
  };
  adoptions.push(row);
  truth.push({ source: "adoptions", row_id: row.application_id, person_id: p.pid, note: "" });
}

// D8: 15 exact duplicate rows (same content, new id): double-submitted bookings and double-scanned tickets
for (let i = 0; i < 10; i++) {
  const src = bookings[int(0, bookings.length - 1)];
  const copy = { ...src, booking_id: `BK-${bId++}` };
  bookings.push(copy);
  const t = truth.find((x) => x.row_id === src.booking_id)!;
  truth.push({ source: "bookings", row_id: copy.booking_id, person_id: t.person_id, note: `D8 exact duplicate of ${src.booking_id}` });
  bump("D8 exact duplicate rows (bookings)");
}
for (let i = 0; i < 5; i++) {
  const src = shop[int(0, shop.length - 1)];
  const copy = { ...src, ticket_id: `TK-${tId++}` };
  shop.push(copy);
  const t = truth.find((x) => x.row_id === src.ticket_id)!;
  truth.push({ source: "shop", row_id: copy.ticket_id, person_id: t.person_id, note: `D8 exact duplicate of ${src.ticket_id}` });
  bump("D8 exact duplicate rows (shop)");
}
bump("D5 people with a second email on the same phone", d5Used.size);

// ---------- write ----------
function toCsv(rows: Row[]): string {
  const cols = Object.keys(rows[0]);
  const esc = (v: string) => (/[",\n]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c] ?? "")).join(","))].join("\n") + "\n";
}
const out = join(process.cwd(), "data");
mkdirSync(join(out, "ground_truth"), { recursive: true });
writeFileSync(join(out, "source_bookings.csv"), toCsv(bookings));
writeFileSync(join(out, "source_vet.csv"), toCsv(vet));
writeFileSync(join(out, "source_shop.csv"), toCsv(shop));
writeFileSync(join(out, "source_adoptions.csv"), toCsv(adoptions));
writeFileSync(join(out, "shelter_dogs.csv"), toCsv(shelterDogs));
writeFileSync(join(out, "ground_truth", "row_truth.csv"), toCsv(truth as unknown as Row[]));

const total = bookings.length + vet.length + shop.length + adoptions.length;
const md = `# Injected defects: ground truth

Generated by \`scripts/generate-data.ts\` (seed 20261204, reference date 2026-11-30).
Re-running the generator produces exactly the same files.

## Row counts

| Source | File | Rows | Carries |
|---|---|---|---|
| Online bookings | source_bookings.csv | ${bookings.length} | name, email, phone, city |
| Vet clinic | source_vet.csv | ${vet.length} | name, phone, city (no email) |
| Shop till | source_shop.csv | ${shop.length} | email only |
| Adoption form | source_adoptions.csv | ${adoptions.length} | name, email, phone, city |
| **Total** | | **${total}** | |

Shelter dogs (not a person source): ${shelterDogs.length}.

**Real (invented) people behind those rows: ${people.length}.**

## Defects injected on purpose

| Code | Defect | Count |
|---|---|---|
${Object.entries(defects).sort().map(([k, v]) => `| ${k.split(" ")[0]} | ${k.split(" ").slice(1).join(" ")} | ${v} |`).join("\n")}

Structural defects (whole column): bookings dates are yyyy-mm-dd, vet and adoption dates are dd/mm/yyyy,
shop timestamps are "yyyy-mm-dd HH:MM", vet amounts use a decimal comma.

## What a correct identity resolution should give

- Every source row with a usable email or phone that belongs to someone already seen joins that person.
- The D5 people (${d5Used.size}) are minted twice by email and then merged by the shared phone (pass 3).
- The D9 people (${d9.length}) cannot be joined to their booking record automatically: their vet rows
  only carry a new phone. They should land in the review queue (pass 4: same name + same city).
- The D17 namesakes (2) also land in the review queue, and a human must REJECT those suggestions.
  This is the reason pass 4 never merges automatically.
- The D12 people (${plusTagPeople.size}) appear as an extra contact (we do not strip +tags, by design).
- The D14 people (${people.filter((p) => p.profile === "vet_shop").length}) appear twice (vet by phone, shop by email): no shared key exists.

\`row_truth.csv\` maps every source row to the invented person it belongs to.
It is used ONLY by \`npm run evaluate\` to measure the resolution; the CRM never reads it.
`;
writeFileSync(join(out, "ground_truth", "DEFECTS.md"), md);
console.log(md);
