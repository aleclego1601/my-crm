/**
 * Success measure of the New Leads segment: of the people whose first web lead is old enough
 * to judge (30+ days ago), how many completed a first visit within 30 days of the lead.
 */
import type { Interaction, Person } from "./types";

const DAY = 86_400_000;
const day = (iso: string) => Date.parse(iso.slice(0, 10) + "T00:00:00Z");

export function leadConversion(persons: Person[], interactions: Interaction[], referenceDate: string, windowDays = 30) {
  const ref = day(referenceDate);
  const active = new Set(persons.filter((p) => !p.merged_into_person_id).map((p) => p.person_id));
  const byPerson = new Map<string, Interaction[]>();
  for (const i of interactions) if (active.has(i.person_id)) byPerson.set(i.person_id, [...(byPerson.get(i.person_id) ?? []), i]);
  let measured = 0, converted = 0, measuring = 0;
  for (const list of byPerson.values()) {
    const leads = list.filter((i) => i.type === "lead").sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
    if (!leads.length) continue;
    const l = day(leads[0].occurred_at);
    // only people who had not visited before the lead are "new"
    if (list.some((i) => i.type !== "lead" && i.status === "completed" && day(i.occurred_at) < l)) continue;
    const visited = list.some((i) => i.type !== "lead" && i.status === "completed" && day(i.occurred_at) >= l && day(i.occurred_at) <= l + windowDays * DAY);
    if (visited) { measured++; converted++; }
    else if (l + windowDays * DAY <= ref) measured++;
    else measuring++;
  }
  return { measured, converted, measuring, rate: measured ? converted / measured : null };
}
