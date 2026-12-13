/** Read helpers used by the pages (public anon key: SELECT only, enforced by RLS). */
import { fetchAll, supabase } from "./supabase/server";
import type { Dog, Interaction, Link, Person, Segment } from "./types";

export async function loadPersons(): Promise<Person[]> {
  const sb = supabase();
  const rows = await fetchAll<Person>((a, b) => sb.from("person").select("*").order("person_id").range(a, b));
  // PostgREST returns bigint/numeric as numbers or strings depending on size: normalise once here
  return rows.map((p) => ({
    ...p,
    grooming_count: Number(p.grooming_count),
    daycare_hotel_count: Number(p.daycare_hotel_count),
    total_visits: Number(p.total_visits),
    total_spend_eur: Number(p.total_spend_eur),
    recency_days: p.recency_days == null ? null : Number(p.recency_days),
    dogs_count: Number(p.dogs_count),
    open_reviews: Number(p.open_reviews),
    source_count: Number(p.source_count),
    lead_recency_days: p.lead_recency_days == null ? null : Number(p.lead_recency_days),
  }));
}

export async function loadInteractions(): Promise<Interaction[]> {
  const sb = supabase();
  const rows = await fetchAll<Interaction>((a, b) => sb.from("interaction").select("*").order("occurred_at", { ascending: false }).range(a, b));
  return rows.map((i) => ({ ...i, amount_eur: i.amount_eur == null ? null : Number(i.amount_eur), duration_units: i.duration_units == null ? null : Number(i.duration_units) }));
}

export async function loadDogs(): Promise<Dog[]> {
  const sb = supabase();
  return fetchAll<Dog>((a, b) => sb.from("dog").select("*").order("dog_id").range(a, b));
}

export async function loadLinks(): Promise<Link[]> {
  const sb = supabase();
  return fetchAll<Link>((a, b) => sb.from("person_source_link").select("*").order("link_id").range(a, b));
}

export async function loadSegments(): Promise<Segment[]> {
  const { data, error } = await supabase().from("segment").select("*").order("segment_id");
  if (error) throw new Error(error.message);
  return (data ?? []) as Segment[];
}

export async function loadReferenceDate(): Promise<string> {
  const { data, error } = await supabase().from("crm_settings").select("reference_date").eq("id", 1).single();
  if (error) throw new Error(error.message);
  return String(data.reference_date).slice(0, 10);
}

export async function loadRaw(table: string, idColumn: string): Promise<Record<string, string | null>[]> {
  const sb = supabase();
  return fetchAll<Record<string, string | null>>((a, b) => sb.from(table).select("*").order(idColumn).range(a, b));
}

export interface Campaign {
  campaign_id: number;
  name: string;
  kind: "segment" | "journey";
  segment_id: number | null;
  subject: string;
  body: string;
  delivery: "demo_log" | "resend_test_inbox";
  created_at: string;
}
export interface CampaignMessage {
  message_id: number;
  campaign_id: number;
  person_id: string;
  channel: "email" | "whatsapp_sms" | "social_ads";
  to_address: string | null;
  status: "sent" | "logged" | "failed" | "held_out";
  error: string | null;
  sent_at: string;
}

export async function loadCampaigns(): Promise<{ campaigns: Campaign[]; messages: CampaignMessage[] }> {
  const sb = supabase();
  const campaigns = await fetchAll<Campaign>((a, b) => sb.from("campaign").select("*").order("created_at", { ascending: false }).range(a, b));
  const messages = await fetchAll<CampaignMessage>((a, b) => sb.from("campaign_message").select("*").order("message_id").range(a, b));
  return { campaigns: campaigns.map((c) => ({ ...c, campaign_id: Number(c.campaign_id) })), messages: messages.map((m) => ({ ...m, campaign_id: Number(m.campaign_id) })) };
}
