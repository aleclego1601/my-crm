/**
 * Writes the synthetic dataset to data/*.csv. Every person, email and phone is invented
 * (emails use the reserved example.com domain, phones are fake 6xx numbers).
 *
 * Dates are relative to the CRM reference date (2026-12-12), so the scenarios below always
 * land in the right segment. Run: npm run generate
 *
 * Scenario map (what each person is here to demonstrate):
 *   Lucía Romero    Champion. 2 dogs. Email typed 3 ways, "Sra." title, future booking.
 *   Javier Moreno   Champion via WhatsApp. One row without email -> exact_phone.
 *   Ana Moreno      Javier's partner: same phone, other name, other dog -> cross_check_review.
 *   Carmen Ruiz     Champion profile but said NO to marketing -> excluded everywhere.
 *   Pablo Herrero   Loyal (grooming only). Dog "Luna".
 *   Elena Navarro   Loyal through daycare only (never grooming), consent via social ads.
 *   Sergio Castillo Loyal profile but unsubscribed (suppression list) -> excluded.
 *   Marta Gil       At Risk (one visit 10 months ago). Later web lead with new email/phone,
 *                   same name + same dog -> probable_name_dog.
 *   Raúl Ortega     At Risk (one daycare day a year ago, booked via WhatsApp).
 *   Nuria Vidal     Trigger: first daycare day 23 days ago, nothing else booked -> enters now.
 *   Diego Prieto    Trigger: entered 41 days ago, no second booking. Dog also called "Luna".
 *   Irene Campos    Trigger: entered, then booked a second daycare day within 30 days (converted).
 *   Sofía Marín     Trigger: entered, then booked grooming within 30 days (converted).
 *   Andrés León     Trigger: first daycare day 12 days ago -> still waiting for day 21.
 *   Hugo Santos     Trigger: excluded, booked a Christmas daycare day before day 21.
 *   Laura Méndez    Trigger: excluded, no marketing consent.
 *   Lucas Vera      New Customer via grooming: first groom 60 days ago -> got in on day 42, message to send.
 *   Inés Ramos      New Customer via grooming: first groom 30 days ago -> waiting for day 42.
 *   Tomás Rey       New Leads: website lead 5 days ago, nothing booked.
 *   Paula Ibáñez    New Leads: grooming enquiry 9 days ago.
 *   Clara Soto      New Leads rule matches but no consent -> excluded.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RAW_COLUMNS } from "../lib/sources";

const REF = Date.UTC(2026, 11, 12); // 2026-12-12
const DAY = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");

/** A date `daysAgo` before the reference date (negative = in the future), in one of the formats sources use. */
function at(daysAgo: number, time: string, style: "iso" | "es" = "iso"): string {
  const d = new Date(REF - daysAgo * DAY);
  const [y, m, dd] = [d.getUTCFullYear(), pad(d.getUTCMonth() + 1), pad(d.getUTCDate())];
  return style === "iso" ? `${y}-${m}-${dd} ${time}` : `${dd}/${m}/${y} ${time}`;
}

type Raw = Record<string, string>;
const grooming: Raw[] = [];
const stays: Raw[] = [];
const leads: Raw[] = [];
const dogNotes: Raw[] = [];
let g = 0, s = 0, l = 0;

interface Who { name: string; phone?: string; email?: string; postal?: string; consent?: string; consentChannel?: string }

function groom(w: Who, dog: string, breed: string, daysAgo: number, time: string, o: { detail?: string; amount?: string; channel?: string; status?: string; bookedDaysBefore?: number; bookedTime?: string; style?: "iso" | "es" } = {}) {
  const id = `G-${String(++g).padStart(4, "0")}`;
  grooming.push({
    raw_grooming_id: id, client_name: w.name, phone: w.phone ?? "", email: w.email ?? "", dog_name: dog, breed,
    service_detail: o.detail ?? "Bath & brush", requested_at: at(daysAgo + (o.bookedDaysBefore ?? 6), o.bookedTime ?? "10:12", o.style),
    appointment_at: at(daysAgo, time, o.style), amount_eur: o.amount ?? "38", channel: o.channel ?? "Reception",
    booking_status: o.status ?? "", postal_code: w.postal ?? "", marketing_consent: w.consent ?? "", consent_channel: w.consentChannel ?? "",
  });
  return id;
}

/** One daycare day: drop-off and pick-up on the same date. */
function daycare(w: Who, dog: string, breed: string, daysAgo: number, o: { amount?: string; channel?: string; status?: string; bookedDaysBefore?: number; bookedTime?: string; inTime?: string; outTime?: string; style?: "iso" | "es" } = {}) {
  const id = `DC-${String(++s).padStart(4, "0")}`;
  stays.push({
    raw_daycare_id: id, owner_name: w.name, phone: w.phone ?? "", dog_name: dog, breed, // no email: this source never asks for one
    requested_at: at(daysAgo + (o.bookedDaysBefore ?? 9), o.bookedTime ?? "19:40", o.style),
    check_in_at: at(daysAgo, o.inTime ?? "08:30", o.style), check_out_at: at(daysAgo, o.outTime ?? "18:00", o.style),
    amount_eur: o.amount ?? "25",
    channel: o.channel ?? "WhatsApp", booking_status: o.status ?? "", postal_code: w.postal ?? "",
    marketing_consent: w.consent ?? "", consent_channel: w.consentChannel ?? "",
  });
  return id;
}

function lead(w: Who, dog: string, interest: string, daysAgo: number, time: string, consent: string, consentChannel = "email") {
  const id = `W-${String(++l).padStart(4, "0")}`;
  leads.push({
    raw_lead_id: id, contact_name: w.name, phone: w.phone ?? "", email: w.email ?? "", dog_name: dog, interest_service: interest,
    postal_code: w.postal ?? "", submitted_at: at(daysAgo, time), consent_given: consent, consent_channel: consentChannel,
  });
  return id;
}

const note = (row: string, source: string, f: { size_or_age?: string; care_notes?: string; grooming_notes?: string; vaccine_status?: string }) =>
  dogNotes.push({ source_name: source, source_row_id: row, size_or_age: f.size_or_age ?? "", care_notes: f.care_notes ?? "", grooming_notes: f.grooming_notes ?? "", vaccine_status: f.vaccine_status ?? "" });

// ---------------------------------------------------------------- Champions
{
  const a = { name: "Sra. Lucía Romero", email: "lucia.romero@example.com", phone: "612 345 101", postal: "28009", consent: "yes", consentChannel: "email" };
  const b = { name: "LUCIA ROMERO", email: " Lucia.Romero@EXAMPLE.com ", phone: "+34 612-345-101", postal: "28009" };
  const c = { name: "Lucia  Romero", email: "lucia.romero@example.com", postal: "28009" };
  const r1 = groom(a, "Bruno", "Golden Retriever", 330, "10:00", { detail: "Full groom", amount: "55", bookedTime: "21:05" });
  groom(b, "Bruno", "Golden Retriever", 240, "11:30", { detail: "Bath & brush", amount: "40", channel: "web" });
  const r3 = groom(c, "Nala", "Cocker Spaniel", 170, "16:15", { detail: "Full groom + nail trim", amount: "48", style: "es" });
  daycare(b, "Bruno", "Golden Retriever", 128, { channel: "Reception", bookedDaysBefore: 40, bookedTime: "12:20" });
  daycare({ ...c, phone: "612.345.101" }, "Nala", "Cocker Spaniel", 75, { inTime: "08:05", outTime: "17:45" });
  groom(a, "Bruno", "Golden Retriever", 60, "09:30", { detail: "Full groom", amount: "55" });
  groom(b, "Nala", "Cocker Spaniel", 14, "12:00", { detail: "Bath & brush", amount: "35", channel: "web", bookedTime: "23:41" });
  groom(a, "Bruno", "Golden Retriever", -8, "10:30", { detail: "Christmas full groom", amount: "55", status: "scheduled", bookedDaysBefore: 20 });
  note(r1, "source_grooming", { size_or_age: "Large, 6 years", care_notes: "Allergic to chicken: no treats with poultry.", grooming_notes: "Short summer cut, keep the tail long.", vaccine_status: "Up to date (rabies 03/2026)" });
  note(r3, "source_grooming", { size_or_age: "Medium, 3 years", care_notes: "Nervous with dryers.", grooming_notes: "Scissors only around the ears.", vaccine_status: "Up to date" });
}
{
  const a = { name: "Javier Moreno", phone: "0034 622 111 202", email: "javi.moreno@example.com", postal: "28010", consent: "yes", consentChannel: "whatsapp" };
  const b = { name: "javier moreno", phone: "622111202", postal: "28010" }; // no email -> exact_phone
  const r1 = groom(a, "Rocky", "Border Collie", 300, "17:00", { amount: "45", channel: "WhatsApp" });
  daycare(b, "Rocky", "Border Collie", 210, { channel: "WhatsApp" });
  groom(b, "Rocky", "Border Collie", 150, "18:30", { amount: "45", channel: "WhatsApp", bookedTime: "22:47" });
  daycare(a, "Rocky", "Border Collie", 90, { inTime: "07:55", outTime: "18:30" });
  daycare(a, "Rocky", "Border Collie", 88, { inTime: "07:55", outTime: "18:30", bookedDaysBefore: 11 });
  groom(b, "Rocky", "Border Collie", 45, "17:30", { amount: "45", channel: "phone" });
  groom(a, "Rocky", "Border Collie", 20, "09:00", { detail: "Full groom + deshedding", amount: "60", channel: "Reception" });
  daycare(b, "Rocky", "Border Collie", 6, { channel: "WhatsApp" });
  note(r1, "source_grooming", { size_or_age: "Medium, 4 years", care_notes: "Very energetic: needs the big yard group.", grooming_notes: "Deshedding treatment in spring and autumn.", vaccine_status: "Up to date" });
  // the partner: same phone (typed differently), different name and dog
  const ana = { name: "Ana Moreno", phone: "622-111-202", postal: "28010" };
  const r2 = groom(ana, "Kira", "Pomeranian", 33, "13:00", { detail: "Puppy bath", amount: "30", channel: "WhatsApp", bookedTime: "08:02" });
  note(r2, "source_grooming", { size_or_age: "Toy, 8 months", grooming_notes: "First grooms: keep sessions short.", vaccine_status: "Puppy series pending 3rd dose" });
}
{
  const a = { name: "Carmen Ruiz", email: "carmen.ruiz@example.com", phone: "633 400 303", postal: "28006", consent: "no" };
  const r1 = groom(a, "Toby", "Shih Tzu", 280, "10:45", { detail: "Full groom", amount: "50" });
  groom(a, "Toby", "Shih Tzu", 200, "11:00", { detail: "Full groom", amount: "50" });
  daycare(a, "Toby", "Shih Tzu", 160, { channel: "Reception", bookedDaysBefore: 60 });
  groom(a, "Toby", "Shih Tzu", 100, "10:15", { detail: "Full groom", amount: "50" });
  groom(a, "Toby", "Shih Tzu", 30, "12:30", { detail: "Bath & brush", amount: "35" });
  note(r1, "source_grooming", { size_or_age: "Small, 9 years", care_notes: "Heart murmur: no long walks, avoid stress.", grooming_notes: "Teddy-bear face.", vaccine_status: "Leptospirosis booster due 01/2027" });
}
// ---------------------------------------------------------------- Loyals
{
  const a = { name: "Pablo Herrero", email: "PABLO.HERRERO@example.com", phone: "644 500 404", postal: "28015", consent: "yes", consentChannel: "email" };
  const r1 = groom(a, "Luna", "West Highland Terrier", 160, "09:15", { amount: "42" });
  groom({ ...a, email: "pablo.herrero@example.com" }, "Luna", "Westie", 110, "09:45", { amount: "42", channel: "web" });
  groom(a, "Luna", "West Highland Terrier", 55, "16:00", { amount: "42", style: "es" });
  groom(a, "Luna", "West Highland Terrier", 9, "10:30", { amount: "42" });
  groom(a, "Luna", "West Highland Terrier", 25, "11:00", { amount: "42", status: "no_show" });
  note(r1, "source_grooming", { size_or_age: "Small, 5 years", care_notes: "Sensitive skin: hypoallergenic shampoo only.", grooming_notes: "Hand-stripping, no clippers on the back.", vaccine_status: "Up to date" });
}
{
  // daycare-only regular: Loyals through the second branch (2+ daycare days, never grooming)
  const a = { name: "Elena Navarro", email: "elena.navarro@example.com", phone: "655 600 505", postal: "28036", consent: "yes", consentChannel: "instagram" };
  daycare(a, "Coco", "Toy Poodle", 140, { channel: "WhatsApp", bookedDaysBefore: 6, bookedTime: "10:12" });
  daycare(a, "Coco", "Toy Poodle", 90, { channel: "WhatsApp" });
  daycare(a, "Coco", "Toy Poodle", 35, { channel: "WhatsApp", bookedTime: "00:15" });
  daycare(a, "Coco", "Toy Poodle", -15, { status: "cancelled", channel: "WhatsApp", bookedDaysBefore: 20 });
}
{
  const a = { name: "Sergio Castillo", email: "sergio.castillo@example.com", phone: "666 700 606", postal: "28020", consent: "yes", consentChannel: "email" };
  groom(a, "Thor", "Miniature Schnauzer", 170, "12:00", { amount: "44" });
  groom(a, "Thor", "Miniature Schnauzer", 100, "12:00", { amount: "44" });
  groom(a, "Thor", "Miniature Schnauzer", 40, "12:15", { amount: "44" });
}
// ---------------------------------------------------------------- At Risk
{
  const a = { name: "Marta Gil", email: "marta.gil@example.com", phone: "677 800 707", postal: "28043", consent: "yes", consentChannel: "email" };
  const r1 = groom(a, "Lola", "French Bulldog", 300, "18:00", { detail: "Bath & brush", amount: "35" });
  note(r1, "source_grooming", { size_or_age: "Small, 2 years", care_notes: "Brachycephalic: no muzzle, watch the heat.", vaccine_status: "Unknown: ask for the booklet" });
  // new email AND new phone, same name and same dog: only a human can say it is her
  lead({ name: "Marta Gil", email: "marta.gil.home@example.com", phone: "699 123 707", postal: "28043" }, "Lola", "daycare", 18, "21:34", "yes");
}
{
  const a = { name: "Raúl Ortega", phone: "688 900 808", postal: "28016", consent: "yes", consentChannel: "whatsapp" };
  const r1 = daycare(a, "Max", "Labrador", 330, { channel: "WhatsApp", bookedTime: "07:12" });
  note(r1, "source_daycare", { size_or_age: "Large, 1 year", care_notes: "Pulls on the lead, friendly with other dogs.", vaccine_status: "Up to date" });
}
// ---------------------------------------------------------------- Journey trigger cases
{
  const a = { name: "Nuria Vidal", email: "nuria.vidal@example.com", phone: "611 010 909", postal: "28033", consent: "yes", consentChannel: "whatsapp" };
  const r1 = daycare(a, "Simba", "Golden Retriever", 23, { channel: "WhatsApp", bookedDaysBefore: 13, bookedTime: "13:30" });
  note(r1, "source_daycare", { size_or_age: "Large, 2 years", care_notes: "Eats twice a day, own food provided.", vaccine_status: "Up to date" });
}
{
  const a = { name: "Diego Prieto", email: "diego.prieto@example.com", phone: "622 020 910", postal: "28033", consent: "yes", consentChannel: "whatsapp" };
  daycare(a, "Luna", "Beagle", 62, { channel: "Reception", inTime: "09:10", outTime: "19:15" });
}
{
  const a = { name: "Irene Campos", email: "irene.campos@example.com", phone: "633 030 911", postal: "28001", consent: "yes", consentChannel: "whatsapp" };
  daycare(a, "Milo", "Jack Russell", 41, { channel: "WhatsApp", bookedDaysBefore: 13 });
  // second booking made 31 days after the first day (= 10 days after entering the journey), for late December
  daycare(a, "Milo", "Jack Russell", -14, { channel: "WhatsApp", status: "scheduled", bookedDaysBefore: 24, bookedTime: "20:20" });
}
{
  const a = { name: "Sofía Marín", email: "sofia.marin@example.com", phone: "644 040 912", postal: "28007", consent: "yes", consentChannel: "email" };
  daycare(a, "Nala", "Border Collie", 73, { channel: "Reception", bookedDaysBefore: 11 });
  groom(a, "Nala", "Border Collie", 29, "10:00", { amount: "45", channel: "web", bookedDaysBefore: 11, bookedTime: "09:05" });
}
{
  const a = { name: "Andrés León", email: "andres.leon@example.com", phone: "655 050 913", postal: "28100", consent: "yes", consentChannel: "whatsapp" };
  daycare(a, "Pipa", "Mixed breed", 12, { channel: "WhatsApp" });
}
{
  const a = { name: "Hugo Santos", email: "hugo.santos@example.com", phone: "666 060 914", postal: "28108", consent: "yes", consentChannel: "whatsapp" };
  daycare(a, "Kai", "Siberian Husky", 30, { channel: "Reception", bookedDaysBefore: 13 });
  daycare(a, "Kai", "Siberian Husky", -12, { channel: "Reception", status: "scheduled", bookedDaysBefore: 37, bookedTime: "18:50" });
}
{
  const a = { name: "Laura Méndez", email: "laura.mendez@example.com", phone: "677 070 915", postal: "28223", consent: "no" };
  daycare(a, "Duna", "Galgo", 28, { channel: "WhatsApp", bookedDaysBefore: 12 });
}
// grooming-first new customers: their journey message comes on day 42 (a coat needs the next groom after ~6 weeks)
{
  const a = { name: "Lucas Vera", email: "lucas.vera@example.com", phone: "688 080 916", postal: "28014", consent: "yes", consentChannel: "email" };
  groom(a, "Bimba", "Shih Tzu", 60, "11:30", { detail: "Full groom", amount: "48", channel: "web" }); // booked 66 days ago
}
{
  const a = { name: "Inés Ramos", email: "ines.ramos@example.com", phone: "699 090 917", postal: "28012", consent: "yes", consentChannel: "email" };
  groom(a, "Ron", "Cavalier King Charles", 30, "17:00", { amount: "40", bookedDaysBefore: 7 }); // booked 37 days ago
}
// ---------------------------------------------------------------- Prospect
lead({ name: "Tomás Rey", email: "tomas.rey@example.com", phone: "6123", postal: "28108" }, "Chispa", "daycare", 5, "11:58", "yes");
// New Leads segment: a recent grooming enquiry (in) and a lead without consent (excluded).
// (person_ids follow arrival order, so new scenarios are always the most recent rows:
// older ones would renumber everybody and change the journey's control group)
lead({ name: "Paula Ibáñez", email: "Paula.Ibanez@example.com", phone: "611 222 333", postal: "28006" }, "Coco", "grooming", 9, "08:47", "yes");
lead({ name: "Clara Soto", email: "clara.soto@example.com", phone: "622 333 444", postal: "28015" }, "Trufa", "daycare", 12, "22:10", "no");


// ---------------------------------------------------------------- background population, with defects ON PURPOSE
// The named people above each demonstrate one case. Below, a realistic crowd of invented customers
// (deterministic: same seed, same files) with the defects real sources have. Every injected defect is
// counted and written to data/DEFECTS.md: that list is the ground truth the ingest is checked against.
let seed = Number(process.env.GEN_SEED ?? 20261212);
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const chance = (p: number) => rnd() < p;

const FIRST = ["Alba", "Adrián", "Beatriz", "Carlos", "Cristina", "Daniel", "Elena", "Fernando", "Gloria", "Héctor", "Isabel", "Jorge", "Julia", "Luis",
  "María", "Mario", "Natalia", "Óscar", "Patricia", "Raquel", "Rubén", "Silvia", "Teresa", "Víctor", "Ángela", "Álvaro", "Carmen", "David", "Eva", "Gonzalo",
  "Irene", "Javier", "Lorena", "Marcos", "Noelia", "Pedro", "Rocío", "Sara", "Tomás", "Verónica"] as const;
const LAST = ["García", "Martínez", "López", "Sánchez", "Pérez", "Gómez", "Fernández", "Jiménez", "Ruiz", "Hernández", "Díaz", "Moreno", "Muñoz", "Álvarez",
  "Romero", "Alonso", "Gutiérrez", "Navarro", "Torres", "Domínguez", "Vázquez", "Ramos", "Gil", "Serrano", "Blanco", "Molina", "Morales", "Suárez", "Ortega",
  "Delgado", "Castro", "Ortiz", "Rubio", "Marín", "Sanz", "Iglesias", "Medina", "Garrido", "Cortés", "Castillo"] as const;
const DOGS = ["Toby", "Luna", "Rocky", "Nala", "Coco", "Max", "Lola", "Bruno", "Kira", "Thor", "Mia", "Simba", "Chispa", "Canela", "Leo", "Nina", "Zeus",
  "Maya", "Olivia", "Duke", "Trufa", "Bimba", "Ron", "Lúa", "Pipa", "Sol", "Golfo", "Laika", "Bobby", "Frida"] as const;
const BREEDS = ["Labrador", "Golden Retriever", "Border Collie", "Yorkshire", "Chihuahua", "French Bulldog", "Beagle", "Shih Tzu", "Cocker Spaniel",
  "Mixed breed", "Poodle", "Jack Russell", "Maltese", "German Shepherd", "Schnauzer", "Bichon Frisé", "Galgo", "Pomeranian"] as const;
const POSTALS = ["28001", "28006", "28009", "28007", "28010", "28015", "28003", "28020", "28039", "28016", "28036", "28043", "28033", "28108", "28100", "28223"] as const;
const TIMES = ["09:00", "09:30", "10:15", "11:00", "11:45", "12:30", "16:00", "16:45", "17:30", "18:15"] as const;
const ascii = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const D = {
  people: 0, partners: 0, emailVariant: 0, nameVariant: 0, phoneFormat: 0, esDate: 0, secondEmail: 0, emptyEmail: 0,
  phoneInNameKept: 0, phoneInNameLost: 0, exactDuplicate: 0, invalidEmail: 0, probableNewContact: 0, noEmailPeople: 0,
};

const used = new Set<string>();
const phoneDigits = () => {
  for (;;) {
    const p = `7${int(10, 99)}${int(100000, 999999)}`;
    if (!used.has(p)) return used.add(p), p;
  }
};
/** One of the formats people really type. */
const phoneAs = (d: string) => {
  const f = int(0, 5);
  if (f > 0) D.phoneFormat++;
  return [d, `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`, `+34 ${d}`, `0034 ${d.slice(0, 3)} ${d.slice(3)}`, `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`, `(+34) ${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`][f];
};
const nameAs = (n: string) => {
  if (!chance(0.25)) return n;
  D.nameVariant++;
  return pick([n.toUpperCase(), ascii(n), n.replace(" ", "  "), `Sra. ${n}`, ` ${n} `]);
};
const emailAs = (e: string) => {
  if (!chance(0.25)) return e;
  D.emailVariant++;
  return pick([e.toUpperCase(), ` ${e}`, `${e} `, e.charAt(0).toUpperCase() + e.slice(1)]);
};

interface Bg { first: string; last: string; email: string | null; phone: string; dog: string; breed: string; postal: string; consent: string; channel: string }
const crowd: Bg[] = [];
const names = new Set<string>();
while (crowd.length < 110) {
  const first = pick(FIRST), last = pick(LAST);
  if (names.has(first + last)) continue;
  names.add(first + last);
  const hasEmail = chance(0.85);
  if (!hasEmail) D.noEmailPeople++;
  crowd.push({
    first, last, email: hasEmail ? `${ascii(first)}.${ascii(last)}${int(1, 99)}@example.com` : null, phone: phoneDigits(),
    dog: pick(DOGS), breed: pick(BREEDS), postal: pick(POSTALS),
    consent: chance(0.72) ? "yes" : chance(0.7) ? "no" : "", channel: pick(["email", "email", "email", "whatsapp", "whatsapp", "instagram"]),
  });
}
D.people = crowd.length;

const sameRows: { kind: "g" | "d"; row: Raw }[] = [];
for (const [i, b] of crowd.entries()) {
  const full = `${b.first} ${b.last}`;
  const who = (o: Partial<Who> = {}): Who => ({ name: nameAs(full), email: b.email ? emailAs(b.email) : "", phone: phoneAs(b.phone), postal: b.postal, consent: b.consent, consentChannel: b.channel, ...o });
  // what this person does: lead only, grooming, daycare or both; and how recently
  const r = rnd();
  const lines = r < 0.1 ? "lead" : r < 0.48 ? "g" : r < 0.72 ? "d" : "gd";
  const lastAgo = chance(0.6) ? int(1, 120) : chance(0.45) ? int(121, 270) : int(271, 650);
  if (lines === "lead" || chance(0.15)) {
    lead({ name: nameAs(full), email: b.email ?? `${ascii(b.first)}.${ascii(b.last)}.web@example.com`, phone: phoneAs(b.phone), postal: b.postal },
      b.dog, pick(["grooming", "daycare"]), lines === "lead" ? int(2, 80) : lastAgo + int(20, 120), pick(TIMES), b.consent || "yes", b.channel === "whatsapp" ? "whatsapp" : "email");
    if (lines === "lead") continue;
  }
  if (lines.includes("g")) {
    let ago = lastAgo + int(0, 20) * (lines === "gd" ? 1 : 0);
    for (let k = int(1, 6); k > 0; k--, ago += int(35, 75)) {
      if (ago > 700) break;
      const status = chance(0.05) ? pick(["no_show", "cancelled"]) : "";
      let w = who();
      if (b.email && chance(0.1)) { w = { ...w, email: "" }; D.emptyEmail++; }
      else if (b.email && chance(0.04)) { w = { ...w, email: pick([b.email.replace("@", "@@"), "no tiene", b.email.replace(".com", "")]) }; D.invalidEmail++; }
      const es = chance(0.25);
      if (es) D.esDate++;
      const id = groom(w, b.dog, b.breed, ago, pick(TIMES), { amount: String(pick([32, 35, 38, 40, 45, 48, 55, 60])), channel: pick(["Reception", "WhatsApp", "web"]), status, style: es ? "es" : "iso" });
      if (chance(0.03)) sameRows.push({ kind: "g", row: grooming.find((x) => x.raw_grooming_id === id)! });
    }
    if (lastAgo < 60 && chance(0.25)) groom(who(), b.dog, b.breed, -int(5, 40), pick(TIMES), { status: "scheduled", bookedDaysBefore: int(10, 40) });
  }
  if (lines.includes("d")) {
    let ago = lastAgo;
    for (let k = int(1, 9); k > 0; k--, ago += int(4, 30)) {
      if (ago > 700) break;
      let w = who();
      if (chance(0.03)) {
        // the phone typed into the name field: the name is lost; sometimes the phone column too
        const lost = chance(0.5);
        w = { ...w, name: b.phone, phone: lost ? "" : w.phone };
        if (lost) D.phoneInNameLost++; else D.phoneInNameKept++;
      }
      const id = daycare(w, b.dog, b.breed, ago, { channel: pick(["WhatsApp", "WhatsApp", "Reception"]), status: chance(0.04) ? "no_show" : "" });
      if (chance(0.03)) sameRows.push({ kind: "d", row: stays.find((x) => x.raw_daycare_id === id)! });
    }
    if (lastAgo < 30 && chance(0.3)) daycare(who(), b.dog, b.breed, -int(3, 20), { status: "scheduled", bookedDaysBefore: int(5, 20) });
  }
  // the same phone, a second email for the same person (work address on one booking)
  if (b.email && lines.includes("g") && i % 9 === 0) {
    groom(who({ email: `${ascii(b.first)}.${ascii(b.last)}@work-example.com` }), b.dog, b.breed, lastAgo + 3, pick(TIMES), { amount: "38" });
    D.secondEmail++;
  }
  // a partner using the same phone, with another name and another dog: must NOT merge automatically
  if (i % 17 === 0) {
    const partner = `${pick(FIRST.filter((f) => f !== b.first))} ${b.last}`;
    groom({ name: partner, phone: phoneAs(b.phone), postal: b.postal, consent: "yes", consentChannel: "whatsapp" }, pick(DOGS.filter((x) => x !== b.dog)), pick(BREEDS), lastAgo + 10, pick(TIMES), { amount: "40" });
    D.partners++;
  }
  // same name and same dog on a web form, but a new email and a new phone: only a human can say it is them
  if (i % 37 === 5) {
    lead({ name: full, email: `${ascii(b.first)}${int(100, 999)}@example.com`, phone: `6${int(10, 99)}${int(100000, 999999)}`, postal: b.postal }, b.dog, "daycare", int(3, 25), pick(TIMES), "yes");
    D.probableNewContact++;
  }
}
// exact duplicates: the same row exported twice with a new id
for (const { kind, row } of sameRows) {
  if (kind === "g") grooming.push({ ...row, raw_grooming_id: `G-${String(++g).padStart(4, "0")}` });
  else stays.push({ ...row, raw_daycare_id: `DC-${String(++s).padStart(4, "0")}` });
  D.exactDuplicate++;
}
// a person whose ONLY rows lost their phone into the name field is not an extra person: they are just unrecognisable
const digitsOf = (v: string) => (v ?? "").replace(/\D/g, "").replace(/^(0034|34)(?=\d{9}$)/, "");
const traceable = new Set([...grooming, ...stays, ...leads].flatMap((r) => [digitsOf(r.phone), (r.email ?? "").trim().toLowerCase()]).filter(Boolean));
const lostOnly = crowd.filter((b) => [...stays].some((r) => r.owner_name === b.phone) && !traceable.has(b.phone) && !(b.email && traceable.has(b.email))).length;
const bgUnsubscribes = crowd.filter((b) => b.email && b.consent === "yes").slice(3, 6);

// ---------------------------------------------------------------- write CSVs
function csv(rows: Raw[], cols: string[]): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c] ?? "")).join(","))].join("\n") + "\n";
}
const dir = join(process.cwd(), "data");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "source_grooming.csv"), csv(grooming, RAW_COLUMNS.source_grooming));
writeFileSync(join(dir, "source_daycare.csv"), csv(stays, RAW_COLUMNS.source_daycare));
writeFileSync(join(dir, "source_web_lead.csv"), csv(leads, RAW_COLUMNS.source_web_lead));
writeFileSync(join(dir, "dog_notes.csv"), csv(dogNotes, ["source_name", "source_row_id", "size_or_age", "care_notes", "grooming_notes", "vaccine_status"]));
writeFileSync(
  join(dir, "suppression_list.csv"),
  csv(
    [
      { email: "Sergio.Castillo@example.com", phone: "", reason: "Unsubscribed via email link", suppressed_at: at(20, "08:14") },
      ...bgUnsubscribes.map((b, k) => ({ email: b.email!, phone: "", reason: "Unsubscribed via email link", suppressed_at: at(15 + k * 11, "09:02") })),
    ],
    ["email", "phone", "reason", "suppressed_at"],
  ),
);
// ---------------------------------------------------------------- ground truth: the defects injected above
const curatedPeople = 21; // the named scenarios at the top of this file (one human each, Marta counted once)
const humans = curatedPeople + D.people + D.partners; // a probable-match lead is the same human, not a new one
writeFileSync(
  join(dir, "DEFECTS.md"),
  `# Ground truth: defects injected on purpose

Generated by \`npm run generate\` (seed 20261212, same files every run). Every number below is counted while the
rows are written, so it is the answer key the ingest is checked against.

| Rows written | Count |
|---|---|
| Grooming rows | ${grooming.length} |
| Daycare rows | ${stays.length} |
| Web leads | ${leads.length} |
| Suppression list | ${1 + bgUnsubscribes.length} |

| Defect | Rows | What the ingest should do |
|---|---|---|
| Phone typed in other formats (spaces, +34, 0034, dashes, dots) | ${D.phoneFormat} | Normalise to 9 digits, match by phone |
| Name in another form (CAPS, no accents, double space, "Sra.", padding) | ${D.nameVariant} | Clean for display; never used alone to merge |
| Email in another form (caps, spaces) | ${D.emailVariant} | Lowercase and trim, match by email |
| Dates as DD/MM/YYYY instead of ISO | ${D.esDate} | Parse both |
| Email left empty on a booking | ${D.emptyEmail} | Fall back to the phone |
| Email that is not an email ("@@", "no tiene", no domain) | ${D.invalidEmail} | Treated as empty, fall back to the phone |
| A second (work) email for the same person | ${D.secondEmail} | Same phone, so exact_phone: one person, two emails |
| Partner sharing the phone, other name and other dog | ${D.partners} | cross_check_review: NOT merged automatically |
| Same name and dog, new email and new phone, on a web form | ${D.probableNewContact} | probable_name_dog: sent to review |
| Phone typed in the name field, phone column kept | ${D.phoneInNameKept} | Matched by the phone column |
| Phone typed in the name field, phone column empty | ${D.phoneInNameLost} | Nothing to match on: becomes an extra unnamed person (a known false split) |
| The same row exported twice with a new id | ${D.exactDuplicate} | exact_duplicate: linked, not counted again |
| Crowd customers with no email at all | ${D.noEmailPeople} | Phone only: reachable by WhatsApp, not by email |

## Expected result (what Identity & Sources must show after \`npm run ingest\`)

- Real humans in the files: **${humans}** (${curatedPeople} named scenarios + ${D.people} background customers + ${D.partners} partners).
- Partners (${D.partners} here + Ana Moreno) are linked *provisionally* to the person whose phone they share and wait in
  review: they are not new people until someone presses "Separate". If the partner's row is older, it is the other
  person who ends up in review; a partner with a second row (e.g. a future booking) sends that row to review too.
- Probable matches (${D.probableNewContact} here + Marta Gil) stay as separate provisional people until confirmed.
- Rows with the phone in the name and an empty phone column have nothing to match on: each one becomes an unnamed
  person (${D.phoneInNameLost}). This is a known false split, listed so nobody mistakes it for a bug.
  ${lostOnly ? `${lostOnly} of those customers had no other row at all, so they are not extra: they just appear unnamed.` : ""}
- Expected people in the CRM = ${humans} − ${D.partners + 1} partners in review + ${D.probableNewContact + 1} provisional
  + ${D.phoneInNameLost - lostOnly} extra unnamed = **${humans - (D.partners + 1) + D.probableNewContact + 1 + D.phoneInNameLost - lostOnly}**.
- Expected exact_duplicate links: **${D.exactDuplicate}**.
`,
);
console.log(`wrote data/: ${grooming.length} grooming, ${stays.length} daycare days, ${leads.length} web leads, ${dogNotes.length} dog notes, ${1 + bgUnsubscribes.length} suppressions, DEFECTS.md`);

