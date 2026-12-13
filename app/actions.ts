"use server";
/**
 * Every write the app can do. They run on the server with the SECRET key (never in the browser).
 * The brief asks for a CRM anyone can open and try, so there is no login and no passcode.
 */
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseDb } from "@/lib/db-supabase";
import { ingestRow, loadKnownPersons, referenceDate } from "@/lib/pipeline";
import { RAW_COLUMNS, SOURCE_BY_NAME, toNormRow, type SourceName } from "@/lib/sources";
import { normalizeAmount, normalizeDate, normalizeDogName } from "@/lib/normalize";
import { criteriaFromForm, evaluate, type Criteria } from "@/lib/segments";
import { deliveryMode, personalize, sendViaResend, toRecipients, withFooter } from "@/lib/campaigns";
import { awaitingMessage, evaluateTrigger, journeyName, type Line } from "@/lib/trigger";
import { loadCampaigns, loadDogs, loadInteractions, loadPersons, loadReferenceDate, loadSegments } from "@/lib/data";
import { buildPolicy, reactivationStops, STOP_DAYS } from "@/lib/contact-policy";
import type { Person } from "@/lib/types";

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return v == null || String(v).trim() === "" ? null : String(v).trim();
};

function go(path: string, msg: string): never {
  revalidatePath("/", "layout");
  const [base, hash] = path.split("#");
  redirect(`${base}${base.includes("?") ? "&" : "?"}msg=${encodeURIComponent(msg)}${hash ? `#${hash}` : ""}`);
}

const db = () => supabaseDb(supabaseAdmin());

/** "Now" as Madrid wall-clock time, stored the same way as every typed date (see lib/format.ts). */
const nowLocal = () => new Date().toLocaleString("sv-SE", { timeZone: "Europe/Madrid" }).slice(0, 16).replace(" ", "T") + ":00.000Z";

// ------------------------------------------------------------------ interactions
export async function addInteraction(f: FormData) {
  const personId = str(f, "person_id")!;
  const back = `/contacts/${personId}#timeline`;
  const type = str(f, "type") as "grooming" | "daycare" | "lead";
  const occurred = normalizeDate(str(f, "occurred_at"));
  if (!occurred) go(back, "The service date is required.");
  const ended = normalizeDate(str(f, "ended_at"));
  const booked = normalizeDate(str(f, "booked_at")) ?? nowLocal();
  const duration: number | null = type === "daycare" ? 1 : null; // a daycare visit is one day
  const amount = normalizeAmount(str(f, "amount_eur"));
  const sb = supabaseAdmin();
  const { error } = await sb.from("interaction").insert({
    person_id: personId,
    original_person_id: personId,
    dog_id: str(f, "dog_id"),
    type,
    booked_at: booked,
    occurred_at: occurred,
    ended_at: ended,
    duration_units: duration,
    status: str(f, "status") ?? "scheduled",
    amount_eur: amount,
    channel: str(f, "channel"),
    detail: str(f, "detail"),
    source_name: "manual",
    source_row_id: `M-${Date.now().toString(36).toUpperCase()}`,
  });
  if (error) go(back, error.message);
  go(back, `Interaction added. Every derived attribute, segment and the trigger now include it.`);
}

export async function setInteractionStatus(f: FormData) {
  const back = str(f, "back") ?? "/interactions";
  const status = str(f, "status");
  const id = str(f, "interaction_id");
  const { error } = await supabaseAdmin().from("interaction").update({ status }).eq("interaction_id", id);
  if (error) go(back, error.message);
  go(back, `${id} is now ${status}.${status === "completed" ? " If it was a first daycare day, the journey trigger starts counting 21 days." : ""}`);
}

// ------------------------------------------------------------------ raw records (go through the identity rule)
export async function addRawRecord(f: FormData) {
  const source = str(f, "source") as SourceName;
  const back = "/contacts#add-raw";
  const def = SOURCE_BY_NAME[source];
  if (!def) go(back, "Unknown source.");
  const d = db();
  const existing = await d.select(source, def.idColumn);
  const prefix = { source_grooming: "G", source_daycare: "DC", source_web_lead: "W" }[source];
  const next = 1 + Math.max(0, ...existing.map((r) => Number(String(r[def.idColumn]).replace(/\D/g, "")) || 0));
  const rowId = `${prefix}-${String(next).padStart(4, "0")}`;
  const raw: Record<string, string | null> = {};
  for (const c of RAW_COLUMNS[source]) raw[c] = c === def.idColumn ? rowId : ((f.get(c) as string | null) ?? null) || null;
  if (!raw[def.nameColumn] && !raw.email && !raw.phone) go(back, "Type at least a name, an email or a phone.");
  // like any source system, the row is stamped with the time it was received if no time was typed
  const stamp = source === "source_web_lead" ? "submitted_at" : "requested_at";
  if (!raw[stamp]) raw[stamp] = nowLocal().slice(0, 16).replace("T", " ");

  await d.insertIgnore(source, [raw], def.idColumn); // stored exactly as typed
  const ref = await referenceDate(d);
  const { people } = await loadKnownPersons(d, ref);
  const r = await ingestRow(d, toNormRow(source, raw, ref), people);
  go(`/contacts/${r.personId}`, `Raw row ${rowId} stored in ${source} and resolved: ${r.decision.method} / ${r.decision.status} -> ${r.personId}. ${r.decision.note}`);
}

// ------------------------------------------------------------------ identity review
async function getLink(id: string | null) {
  const { data, error } = await supabaseAdmin().from("person_source_link").select("*").eq("link_id", id).single();
  if (error || !data) throw new Error("Link not found.");
  return data as { link_id: string; person_id: string; source_name: SourceName; source_row_id: string; match_method: string; review_status: string; candidate_person_id: string | null };
}

const decided = (status: string, extra: Record<string, unknown> = {}) => ({ review_status: status, decided_at: new Date().toISOString(), ...extra });

/** Confirm: the row IS that person. Probable matches are merged into the candidate (the new id stays, pointing at it). */
export async function confirmLink(f: FormData) {
  const back = "/identity#review";
  const l = await getLink(str(f, "link_id"));
  const sb = supabaseAdmin();
  if (l.match_method === "probable_name_dog" && l.candidate_person_id) {
    const { error } = await sb.rpc("merge_persons", { p_survivor: l.candidate_person_id, p_loser: l.person_id, p_reason: `Confirmed probable match (name + dog), link ${l.link_id}` });
    if (error) go(back, error.message);
    await sb.from("person_source_link").update(decided("confirmed_match")).eq("link_id", l.link_id);
    go(back, `Confirmed: ${l.person_id} merged into ${l.candidate_person_id}. ${l.person_id} is kept with merged_into_person_id = ${l.candidate_person_id}.`);
  }
  await sb.from("person_source_link").update(decided("confirmed_match")).eq("link_id", l.link_id);
  go(back, `Confirmed: ${l.source_row_id} belongs to ${l.person_id} (same household, same customer record).`);
}

/** Separate: the row is somebody else. Cross-checks get their own new person; probable matches stay apart. */
export async function separateLink(f: FormData) {
  const back = "/identity#review";
  const l = await getLink(str(f, "link_id"));
  const sb = supabaseAdmin();
  if (l.match_method === "cross_check_review") {
    const d = db();
    const def = SOURCE_BY_NAME[l.source_name];
    const [raw] = await d.select(l.source_name, "*", { [def.idColumn]: l.source_row_id });
    const n = toNormRow(l.source_name, raw as Record<string, string | null>, await referenceDate(d));
    const p = await d.insert("person_core", { full_name: n.fullName, name_norm: n.nameNorm, email_norm: n.emailNorm, phone_norm: n.phoneNorm, postal_code: n.postalCode });
    const { error } = await sb.rpc("move_source_row", {
      p_source: l.source_name, p_row: l.source_row_id, p_person: p.person_id, p_dog_name: n.dogName, p_dog_name_norm: normalizeDogName(n.dogName), p_breed: n.breed,
    });
    if (error) go(back, error.message);
    await sb.from("person_source_link").update(decided("separated_cross_data", { candidate_person_id: l.person_id })).eq("link_id", l.link_id);
    go(back, `Separated: ${l.source_row_id} now belongs to a new person ${p.person_id}. Its interaction left ${l.person_id}, whose counts were recalculated.`);
  }
  await sb.from("person_source_link").update(decided("separated_cross_data")).eq("link_id", l.link_id);
  go(back, `Kept apart: ${l.person_id} and ${l.candidate_person_id} are two different people.`);
}

/** Undo a review decision and put the link back in the queue. */
export async function reopenLink(f: FormData) {
  const back = "/identity#review";
  const l = await getLink(str(f, "link_id"));
  const sb = supabaseAdmin();
  if (l.match_method === "probable_name_dog" && l.review_status === "confirmed_match") {
    const { data: lp } = await sb.from("person_source_link").select("original_person_id").eq("link_id", l.link_id).single();
    const { error } = await sb.rpc("unmerge_person", { p_loser: lp!.original_person_id });
    if (error) go(back, error.message);
  }
  if (l.match_method === "cross_check_review" && l.review_status === "separated_cross_data" && l.candidate_person_id) {
    const { error } = await sb.rpc("merge_persons", { p_survivor: l.candidate_person_id, p_loser: l.person_id, p_reason: `Separation of ${l.source_row_id} undone` });
    if (error) go(back, error.message);
  }
  await sb.from("person_source_link").update({ review_status: "needs_review", decided_at: null }).eq("link_id", l.link_id);
  go(back, `Decision undone: link ${l.link_id} is back in the review queue.`);
}

// ------------------------------------------------------------------ merges
export async function mergePersons(f: FormData) {
  const survivor = str(f, "survivor")?.toUpperCase();
  const loser = str(f, "loser")?.toUpperCase();
  const back = `/identity?a=${survivor ?? ""}&b=${loser ?? ""}#merge`;
  if (!survivor || !loser) go(back, "Choose both persons.");
  const { error } = await supabaseAdmin().rpc("merge_persons", { p_survivor: survivor, p_loser: loser, p_reason: str(f, "reason") ?? "Manual merge" });
  if (error) go(back, error.message);
  go("/identity#merge", `Merged ${loser} into ${survivor}. ${loser} is kept, pointing at ${survivor}.`);
}

export async function undoMerge(f: FormData) {
  const back = "/identity#merge";
  const loser = str(f, "merged_id");
  const sb = supabaseAdmin();
  const { error } = await sb.rpc("unmerge_person", { p_loser: loser });
  if (error) go(back, error.message);
  // a merge that came from confirming a probable match goes back to the review queue
  await sb.from("person_source_link").update({ review_status: "needs_review", decided_at: null })
    .eq("original_person_id", loser).eq("match_method", "probable_name_dog").eq("review_status", "confirmed_match");
  go(back, `Merge undone: ${loser} is active again with its own rows, dogs and consent.`);
}

// ------------------------------------------------------------------ consent, suppression, dogs
export async function updateConsent(f: FormData) {
  const personId = str(f, "person_id")!;
  const back = `/contacts/${personId}#consent`;
  const yes = str(f, "consent_marketing") === "true";
  const channel = yes ? str(f, "consent_channel") ?? "email" : "none";
  const { error } = await supabaseAdmin().from("consent_event").insert({
    person_id: personId, original_person_id: personId, consent_marketing: yes, consent_channel: channel,
    captured_at: nowLocal(), source_name: "manual", source_row_id: null,
  });
  if (error) go(back, error.message);
  go(back, `Consent recorded (${yes ? `yes, by ${channel}` : "no"}). The previous answer stays in the history.`);
}

export async function suppressPerson(f: FormData) {
  const personId = str(f, "person_id")!;
  const back = `/contacts/${personId}#consent`;
  const sb = supabaseAdmin();
  if (str(f, "lift") === "true") {
    const { data: p } = await sb.from("person_core").select("email_norm,phone_norm").eq("person_id", personId).single();
    const ors = [`person_id.eq.${personId}`];
    if (p?.email_norm) ors.push(`email_norm.eq."${p.email_norm}"`);
    if (p?.phone_norm) ors.push(`phone_norm.eq."${p.phone_norm}"`);
    const { error } = await sb.from("suppression").update({ lifted_at: new Date().toISOString() }).is("lifted_at", null).or(ors.join(","));
    if (error) go(back, error.message);
    go(back, "Suppression lifted (kept in the history with its date).");
  }
  const { error } = await sb.from("suppression").insert({
    person_id: personId, original_person_id: personId, reason: str(f, "reason") ?? "Asked not to be contacted", suppressed_at: nowLocal(),
  });
  if (error) go(back, error.message);
  go(back, "Suppressed: the person keeps their history but leaves every segment and the trigger.");
}

export async function updateDog(f: FormData) {
  const personId = str(f, "person_id")!;
  const back = `/contacts/${personId}#dogs`;
  const patch: Record<string, string | null> = {};
  for (const k of ["breed", "size_or_age", "care_notes", "grooming_notes", "vaccine_status"]) patch[k] = str(f, k);
  const { error } = await supabaseAdmin().from("dog").update(patch).eq("dog_id", str(f, "dog_id"));
  if (error) go(back, error.message);
  go(back, "Dog notes saved: every service and employee now sees them.");
}

// ------------------------------------------------------------------ settings and segments
export async function setReferenceDate(f: FormData) {
  const back = str(f, "back") ?? "/";
  const v = str(f, "today") === "true" ? new Date().toISOString().slice(0, 10) : str(f, "reference_date");
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) go(back, "Pick a valid date.");
  const { error } = await supabaseAdmin().from("crm_settings").update({ reference_date: v }).eq("id", 1);
  if (error) go(back, error.message);
  go(back, `Reference date set to ${v}. Recency, lifecycle, segments and the trigger were recalculated.`);
}

export async function saveSegment(f: FormData) {
  const back = "/segments#builder";
  const name = str(f, "name");
  if (!name) go(back, "Give the segment a name.");
  const criteria = criteriaFromForm(f);
  if (!Object.keys(criteria).length) go(back, "Add at least one rule.");
  const { error } = await supabaseAdmin().from("segment").insert({ name, description: str(f, "description"), action: str(f, "action"), criteria, is_preset: false });
  if (error) go(back, error.message);
  go("/segments", `Segment "${name}" saved as a rule. Its count updates by itself as the data changes.`);
}

/** At Risk defined stop: whoever ignored the reactivation message for STOP_DAYS goes on the suppression list for good. */
export async function applyReactivationStop() {
  const back = "/segments#stage-at_risk";
  const [persons, segments, { campaigns, messages }] = await Promise.all([loadPersons(), loadSegments(), loadCampaigns()]);
  const stopped = reactivationStops({ persons, campaigns, messages, segments }).filter((r) => r.status === "stopped" && !r.person.suppressed_flag);
  if (!stopped.length) go(back, "Nobody has reached the stop yet.");
  const sb = supabaseAdmin();
  for (const r of stopped) {
    const { error } = await sb.from("suppression").insert({
      person_id: r.person.person_id, original_person_id: r.person.person_id, email_norm: r.person.email_norm, phone_norm: r.person.phone_norm,
      reason: `Ignored reactivation of ${r.sentAt.slice(0, 10)} (no visit in ${STOP_DAYS} days)`, suppressed_at: nowLocal(),
    });
    if (error) go(back, error.message);
  }
  revalidatePath("/", "layout");
  go(back, `${stopped.length} ${stopped.length === 1 ? "person" : "people"} added to the suppression list. They keep their history but get no more marketing.`);
}

export async function deleteSegment(f: FormData) {
  const back = "/segments";
  const { error } = await supabaseAdmin().from("segment").delete().eq("segment_id", Number(str(f, "segment_id"))).eq("is_preset", false);
  if (error) go(back, error.message);
  go(back, "Custom segment deleted (the three brief segments cannot be deleted).");
}

// ------------------------------------------------------------------ campaigns (send from the CRM)
export async function sendCampaign(f: FormData) {
  const kind = str(f, "kind") === "journey" ? "journey" : "segment";
  const segmentId = str(f, "segment_id");
  const line: Line = str(f, "line") === "grooming" ? "grooming" : "daycare";
  const back = kind === "journey" ? `/segments/send?journey=${line}` : `/segments/send?segment=${segmentId}`;
  const subject = str(f, "subject");
  const body = str(f, "body");
  if (!subject || !body) go(back, "Write a subject and a message.");

  // recipients are recomputed here from live data: the browser cannot add anyone
  const [persons, dogs, segments, interactions, ref] = await Promise.all([loadPersons(), loadDogs(), loadSegments(), loadInteractions(), loadReferenceDate()]);
  const sb = supabaseAdmin();
  let name: string;
  let targets: Person[];
  let heldOut: Person[] = [];
  if (kind === "journey") {
    const { data: journeys } = await sb.from("campaign").select("campaign_id").eq("kind", "journey");
    const ids = new Set((journeys ?? []).map((c) => Number(c.campaign_id)));
    const { data: prior } = await sb.from("campaign_message").select("person_id,campaign_id");
    // nobody gets the journey message twice (control people stay control)
    const done = new Set((prior ?? []).filter((m) => ids.has(Number(m.campaign_id))).map((m) => m.person_id as string));
    const due = awaitingMessage(evaluateTrigger(persons, interactions, ref), done, line);
    targets = due.activated.map((r) => r.person);
    heldOut = due.control.map((r) => r.person);
    name = journeyName(line);
  } else {
    const seg = segments.find((s) => String(s.segment_id) === segmentId);
    if (!seg) go("/segments", "Segment not found.");
    targets = evaluate(persons, seg!.criteria as Criteria).reachable;
    name = `Segment: ${seg!.name}`;
  }
  // contact policy (lib/contact-policy.ts): 1 message / 30 days, never the same one twice, journey first, priority order
  const { campaigns, messages } = await loadCampaigns();
  const policy = buildPolicy({ persons, segments, triggerRows: evaluateTrigger(persons, interactions, ref), campaigns, messages });
  targets = policy.split(targets, kind === "journey" ? { kind: "journey" } : { kind: "segment", segmentId: Number(segmentId), name: segments.find((s) => String(s.segment_id) === segmentId)!.name }).ready;
  if (!targets.length && !heldOut.length) go(back, "Nobody can get a message right now: everyone in this list is waiting because of the contact rules.");

  const mode = deliveryMode();
  const { data: camp, error } = await sb
    .from("campaign")
    .insert({ name, kind, segment_id: kind === "segment" ? Number(segmentId) : null, subject, body, delivery: mode })
    .select()
    .single();
  if (error || !camp) go(back, error?.message ?? "Could not create the campaign.");

  const counts = { sent: 0, logged: 0, failed: 0, held_out: 0 };
  for (const r of toRecipients(targets, dogs)) {
    const subj = personalize(subject!, r);
    const text = withFooter(personalize(body!, r));
    let status: "sent" | "logged" | "failed" = "logged";
    let err: string | null = null;
    if (r.channel === "email" && mode === "resend_test_inbox" && r.address) {
      const res = await sendViaResend(r.address, subj, text);
      status = res.ok ? "sent" : "failed";
      if (!res.ok) err = res.error;
      await new Promise((ok) => setTimeout(ok, 600)); // stay under the provider's rate limit
    }
    counts[status]++;
    await sb.from("campaign_message").insert({
      campaign_id: camp!.campaign_id, person_id: r.person.person_id, original_person_id: r.person.person_id,
      channel: r.channel, to_address: r.address, status, error: err,
    });
  }
  for (const p of heldOut) {
    counts.held_out++;
    await sb.from("campaign_message").insert({
      campaign_id: camp!.campaign_id, person_id: p.person_id, original_person_id: p.person_id,
      channel: p.consent_channel === "whatsapp_sms" ? "whatsapp_sms" : p.consent_channel === "social_ads" ? "social_ads" : "email",
      to_address: null, status: "held_out",
    });
  }
  revalidatePath("/", "layout");
  redirect(
    `/segments/campaigns/${camp!.campaign_id}?msg=${encodeURIComponent(
      `Campaign saved. ${counts.sent} emailed to your test inbox, ${counts.logged} recorded${mode === "demo_log" ? " (demo mode: nothing left the CRM)" : ""}, ${counts.failed} failed, ${counts.held_out} held out as control.`,
    )}`,
  );
}
