/**
 * Welcome journey for NEW CUSTOMERS: "After a first visit with no second booking".
 * One journey per person, started by their FIRST completed visit; the line of that visit sets the timing,
 * matched to how often each need comes back:
 *
 *   Daycare first   message on day 21 after the first day (a weekly/fortnightly habit)
 *   Grooming first  message on day 42 after the first groom (a coat needs the next groom after ~6 weeks)
 *
 *   Entry      on that day, if the person is reachable and has made no second booking
 *   Excluded   unreachable, merged, or already booked again before the day
 *   Control    20 % of entrants are held out (person_id number % 5 = 0), 80 % get the message
 *   Success    rate of a second booking made within 30 days of entry, activated vs control, per line
 *
 * Pure function over the `person` view and the interactions: nothing is stored, so the
 * screen always reflects the current data and the CRM reference date.
 */
import type { Interaction, Person } from "./types";
import { unreachableReasons } from "./segments";

export type Line = "daycare" | "grooming";
export const LINES: Line[] = ["daycare", "grooming"];

export const TRIGGER = {
  name: "Welcome journey: after a first visit with no second booking",
  waitDays: { daycare: 21, grooming: 42 } as Record<Line, number>,
  windowDays: 30,
  controlShare: 0.2,
  lookbackDays: 90, // the screen lists first visits in the last 90 days (42 + 30 fits)
};
export const lineName = (l: Line) => (l === "daycare" ? "Daycare" : "Grooming");
export const journeyName = (l: Line) => `Journey ${lineName(l)} (day ${TRIGGER.waitDays[l]})`;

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
  line: Line; // line of the first visit: sets the day of the message
  firstVisit: Interaction;
  visitDate: string; // yyyy-mm-dd
  entryDate: string;
  daysSinceVisit: number;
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
    const visits = mine.filter((i) => (i.type === "daycare" || i.type === "grooming") && i.status === "completed");
    if (!visits.length) continue;
    const first = visits[0]; // the person's first visit ever, in either line
    const line: Line = first.type === "grooming" ? "grooming" : "daycare";
    const visitDate = (first.ended_at ?? first.occurred_at).slice(0, 10);
    const daysSinceVisit = Math.round((ref - day(visitDate)) / DAY);
    if (daysSinceVisit < 0 || daysSinceVisit > TRIGGER.lookbackDays) continue;

    const entryDate = addDays(visitDate, TRIGGER.waitDays[line]);
    const windowEnd = addDays(entryDate, TRIGGER.windowDays);
    // any later booking (not a lead, not cancelled), in either line, made after the first visit began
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
    rows.push({ person: p, line, firstVisit: first, visitDate, entryDate, daysSinceVisit, state, reasons, group, secondBooking, converted, windowEnd });
  }
  return rows.sort((a, b) => a.visitDate.localeCompare(b.visitDate));
}

export function triggerSummary(all: TriggerRow[], line?: Line) {
  const rows = line ? all.filter((r) => r.line === line) : all;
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
export function awaitingMessage(all: TriggerRow[], alreadyHandled: Set<string>, line?: Line) {
  const rows = line ? all.filter((r) => r.line === line) : all;
  const open = rows.filter((r) => r.state === "entered" && r.converted === null && !alreadyHandled.has(r.person.person_id));
  return { activated: open.filter((r) => r.group === "activated"), control: open.filter((r) => r.group === "control") };
}
