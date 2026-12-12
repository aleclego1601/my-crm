/**
 * Journey trigger: "After a first stay or daycare day with no second booking (day 21)".
 *
 *   Event      a daycare or hotel interaction becomes `completed` (the person's FIRST one)
 *   Entry      day 21 after check-out, if at that moment the person
 *                - is reachable (consent, not suppressed, not merged, valid address)
 *                - has exactly 1 completed daycare/hotel stay
 *                - has made no second booking and has nothing scheduled (has_future_booking = false)
 *   Excluded   unreachable, merged, or already booked again before day 21
 *   Control    20 % of entrants are held out (person_id number % 5 = 0), 80 % get the message
 *   Success    rate of a second booking made within 30 days of entry, activated vs control
 *
 * Pure function over the `person` view and the interactions: nothing is stored, so the
 * screen always reflects the current data and the CRM reference date.
 */
import type { Interaction, Person } from "./types";
import { unreachableReasons } from "./segments";

export const TRIGGER = {
  name: "Post first stay or daycare with no second booking (day 21)",
  waitDays: 21,
  windowDays: 30,
  controlShare: 0.2,
  lookbackDays: 90, // the screen lists first stays that ended in the last 90 days
};

const DAY = 86_400_000;
const day = (iso: string) => Date.parse(iso.slice(0, 10) + "T00:00:00Z");
export const addDays = (iso: string, n: number) => new Date(day(iso) + n * DAY).toISOString().slice(0, 10);

export function isControl(personId: string): boolean {
  const n = Number(personId.replace(/\D/g, ""));
  return n % Math.round(1 / TRIGGER.controlShare) === 0;
}

export type TriggerState = "waiting" | "entered" | "excluded";

export interface TriggerRow {
  person: Person;
  stay: Interaction;
  stayEnd: string; // yyyy-mm-dd
  entryDate: string;
  daysSinceStay: number;
  state: TriggerState;
  reasons: string[];
  group: "activated" | "control" | null;
  secondBooking: Interaction | null;
  converted: boolean | null; // null = measurement window still open
  windowEnd: string;
}

const bookedAt = (i: Interaction) => i.booked_at ?? i.occurred_at;

export function evaluateTrigger(persons: Person[], interactions: Interaction[], referenceDate: string): TriggerRow[] {
  const ref = day(referenceDate);
  const byPerson = new Map<string, Interaction[]>();
  for (const i of interactions) {
    if (!byPerson.has(i.person_id)) byPerson.set(i.person_id, []);
    byPerson.get(i.person_id)!.push(i);
  }
  const rows: TriggerRow[] = [];

  for (const p of persons) {
    if (p.merged_into_person_id) continue; // merged ids have no interactions of their own
    const mine = (byPerson.get(p.person_id) ?? []).sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
    const stays = mine.filter((i) => (i.type === "daycare" || i.type === "hotel") && i.status === "completed");
    if (!stays.length) continue;
    const first = stays[0];
    const stayEnd = (first.ended_at ?? first.occurred_at).slice(0, 10);
    const daysSinceStay = Math.round((ref - day(stayEnd)) / DAY);
    if (daysSinceStay < 0 || daysSinceStay > TRIGGER.lookbackDays) continue;

    const entryDate = addDays(stayEnd, TRIGGER.waitDays);
    const windowEnd = addDays(entryDate, TRIGGER.windowDays);
    // any later booking (not a lead, not cancelled) made after the first stay began
    const later = mine
      .filter((i) => i !== first && i.type !== "lead" && i.status !== "cancelled" && bookedAt(i) > first.occurred_at)
      .sort((a, b) => bookedAt(a).localeCompare(bookedAt(b)));
    const bookedBeforeEntry = later.filter((i) => day(bookedAt(i)) <= day(entryDate));
    const scheduledFromBefore = mine.filter(
      (i) => i.status === "scheduled" && day(i.occurred_at) > day(entryDate) && day(bookedAt(i)) <= day(first.occurred_at),
    );

    const reasons: string[] = [];
    const unreachable = unreachableReasons(p);
    if (unreachable.length) reasons.push(...unreachable.map((r) => `not reachable: ${r}`));
    if (bookedBeforeEntry.length) {
      const b = bookedBeforeEntry[0];
      reasons.push(`second booking already made on ${bookedAt(b).slice(0, 10)} (${b.type}${b.status === "scheduled" ? ", scheduled" : ""})`);
    }
    if (scheduledFromBefore.length) reasons.push("already had a future booking");

    let state: TriggerState;
    if (reasons.length) state = "excluded";
    else if (day(entryDate) > ref) state = "waiting";
    else state = "entered";

    let group: TriggerRow["group"] = null;
    let secondBooking: Interaction | null = null;
    let converted: boolean | null = null;
    if (state === "entered") {
      group = isControl(p.person_id) ? "control" : "activated";
      secondBooking = later.find((i) => day(bookedAt(i)) > day(entryDate) && day(bookedAt(i)) <= day(windowEnd)) ?? null;
      converted = secondBooking ? true : day(windowEnd) <= ref ? false : null;
    }
    rows.push({ person: p, stay: first, stayEnd, entryDate, daysSinceStay, state, reasons, group, secondBooking, converted, windowEnd });
  }
  return rows.sort((a, b) => a.stayEnd.localeCompare(b.stayEnd));
}

export function triggerSummary(rows: TriggerRow[]) {
  const g = (name: "activated" | "control") => {
    const r = rows.filter((x) => x.group === name);
    const measured = r.filter((x) => x.converted !== null);
    const converted = r.filter((x) => x.converted === true).length;
    return { entered: r.length, measured: measured.length, converted, rate: measured.length ? converted / measured.length : null };
  };
  return {
    waiting: rows.filter((r) => r.state === "waiting").length,
    entered: rows.filter((r) => r.state === "entered").length,
    excluded: rows.filter((r) => r.state === "excluded").length,
    activated: g("activated"),
    control: g("control"),
  };
}

/**
 * Who should get the journey message NOW: entered, measurement window still open, no second
 * booking yet, and not messaged (or held out) before. Returns activated and control separately.
 */
export function awaitingMessage(rows: TriggerRow[], alreadyHandled: Set<string>) {
  const open = rows.filter((r) => r.state === "entered" && r.converted === null && !alreadyHandled.has(r.person.person_id));
  return { activated: open.filter((r) => r.group === "activated"), control: open.filter((r) => r.group === "control") };
}
