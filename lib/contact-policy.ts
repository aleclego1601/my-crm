/**
 * Contact policy: one well-timed message per person, never two that overlap or repeat.
 *
 *   1. Frequency cap     at most ONE marketing message per person every CAP_DAYS days,
 *                        counting every segment campaign and the journey together.
 *   2. Never repeated    a person never gets the same segment's message twice
 *                        (the journey already sends once per person).
 *   3. Journey first     whoever is waiting for their journey day (21 or 42) or is inside the journey's 30-day
 *                        window (activated OR control) gets no segment message meanwhile:
 *                        the journey's timing wins and the control group stays clean.
 *   4. Priority          if someone fits several segments, the most time-sensitive one wins:
 *                        journey > New Leads > At Risk > Loyals > Champions > custom segments.
 *
 * Pure functions over data the pages already load: counts, send buttons, the send page,
 * the server action and the CSV export all use the same rules.
 */
import { evaluate, type Criteria } from "./segments";
import type { TriggerRow } from "./trigger";
import type { Person } from "./types";

export const CAP_DAYS = 30;
export const PRIORITY = ["journey", "New Leads", "At Risk", "Loyals", "Champions"] as const;
export const rankOf = (name: string) => {
  const i = (PRIORITY as readonly string[]).indexOf(name);
  return i < 0 ? PRIORITY.length : i; // custom segments go last
};

const DAY = 86_400_000;

export type Audience = { kind: "journey" } | { kind: "segment"; segmentId: number; name: string };
export type HoldCode = "frequency_cap" | "already_received" | "journey_first" | "higher_priority";
export interface Hold { code: HoldCode; text: string; until?: string }

interface Msg { person_id: string; campaign_id: number; status: string; sent_at: string }
interface Camp { campaign_id: number; kind: string; segment_id: number | null; name: string }
interface Seg { segment_id: number; name: string; criteria: unknown }

export const HOLD_LABEL: Record<HoldCode, string> = {
  frequency_cap: "1 message / 30 days",
  already_received: "already got this message",
  journey_first: "journey goes first",
  higher_priority: "higher-priority segment",
};

export function buildPolicy(input: { persons: Person[]; segments: Seg[]; triggerRows: TriggerRow[]; campaigns: Camp[]; messages: Msg[]; now?: number }) {
  const now = input.now ?? Date.now();
  const camp = new Map(input.campaigns.map((c) => [Number(c.campaign_id), c]));

  // last real contact per person, and which segment messages each person already got
  const last = new Map<string, Msg>();
  const got = new Map<string, Map<number, string>>();
  for (const m of input.messages) {
    if (m.status !== "sent" && m.status !== "logged") continue; // held_out and failed are not contacts
    const prev = last.get(m.person_id);
    if (!prev || m.sent_at > prev.sent_at) last.set(m.person_id, m);
    const c = camp.get(Number(m.campaign_id));
    if (c?.kind === "segment" && c.segment_id != null) {
      const mine = got.get(m.person_id) ?? new Map<number, string>();
      if (!mine.has(Number(c.segment_id))) mine.set(Number(c.segment_id), m.sent_at);
      got.set(m.person_id, mine);
    }
  }

  // people the journey has reserved (waiting for their journey day, or inside the open measuring window)
  const journey = new Map<string, string>();
  for (const r of input.triggerRows) {
    if (r.state === "waiting") journey.set(r.person.person_id, `waiting for the welcome journey message (${r.entryDate})`);
    else if (r.state === "entered" && r.converted === null) journey.set(r.person.person_id, `in the welcome journey (${r.group}) until ${r.windowEnd}`);
  }

  // reachable members of every segment, to apply the priority order
  const memberOf = new Map<string, { segmentId: number; name: string; rank: number }[]>();
  for (const s of input.segments) {
    for (const p of evaluate(input.persons, s.criteria as Criteria).reachable) {
      memberOf.set(p.person_id, [...(memberOf.get(p.person_id) ?? []), { segmentId: Number(s.segment_id), name: s.name, rank: rankOf(s.name) }]);
    }
  }

  function hold(personId: string, aud: Audience): Hold | null {
    if (aud.kind === "segment") {
      const when = got.get(personId)?.get(aud.segmentId);
      if (when) return { code: "already_received", text: `received on ${when.slice(0, 10)}; the same message is never sent twice` };
    }
    const l = last.get(personId);
    if (l) {
      const age = Math.floor((now - Date.parse(l.sent_at)) / DAY);
      if (age < CAP_DAYS) {
        const until = new Date(Date.parse(l.sent_at) + CAP_DAYS * DAY).toISOString().slice(0, 10);
        const from = camp.get(Number(l.campaign_id))?.name ?? "a campaign";
        return { code: "frequency_cap", text: `contacted ${age === 0 ? "today" : `${age} day${age === 1 ? "" : "s"} ago`} (${from}); next possible on ${until}`, until };
      }
    }
    if (aud.kind === "segment") {
      const j = journey.get(personId);
      if (j) return { code: "journey_first", text: j };
      const mine = rankOf(aud.name);
      const higher = (memberOf.get(personId) ?? [])
        .filter((m) => m.segmentId !== aud.segmentId && m.rank < mine && !got.get(personId)?.has(m.segmentId))
        .sort((a, b) => a.rank - b.rank);
      if (higher.length) return { code: "higher_priority", text: `also in ${higher[0].name}, which goes first` };
    }
    return null;
  }

  /** Splits a reachable audience into who can get the message now and who waits (with the reason). */
  function split(people: Person[], aud: Audience) {
    const ready: Person[] = [];
    const held: { person: Person; hold: Hold }[] = [];
    for (const p of people) {
      const h = hold(p.person_id, aud);
      if (h) held.push({ person: p, hold: h });
      else ready.push(p);
    }
    return { ready, held };
  }

  return { hold, split };
}
