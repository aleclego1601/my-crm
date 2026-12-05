"use server";

import { revalidatePath } from "next/cache";
import { supabase } from "@/lib/supabase/server";
import { supabaseAdmin, checkPasscode } from "@/lib/supabase/admin";
import { applyCriteria, audienceView, sanitizeCriteria, type Channel } from "@/lib/segments";

export interface Preview {
  count: number;
  sample: { contact_id: number; full_name: string; lifecycle_stage: string; value_cluster: string; total_value_eur: number; days_since_last_interaction: number | null }[];
  error?: string;
}

/** Live count: runs the rule against the consent-filtered audience view. */
export async function previewSegment(channel: Channel, rawCriteria: unknown): Promise<Preview> {
  try {
    const c = sanitizeCriteria(rawCriteria);
    const ch: Channel = channel === "sms" ? "sms" : "email";
    const { data, count, error } = await applyCriteria(
      supabase()
        .from(audienceView(ch))
        .select("contact_id,full_name,lifecycle_stage,value_cluster,total_value_eur,days_since_last_interaction", { count: "exact" }),
      c,
    )
      .order("total_value_eur", { ascending: false })
      .limit(8);
    if (error) throw new Error(error.message);
    return { count: count ?? 0, sample: data ?? [] };
  } catch (e) {
    return { count: 0, sample: [], error: (e as Error).message };
  }
}

/** Saves the DEFINITION (criteria JSON), never the rows. */
export async function saveSegment(input: {
  id?: number;
  name: string;
  description: string;
  activationPlay: string;
  channel: Channel;
  criteria: unknown;
  passcode?: string;
}): Promise<{ id?: number; error?: string }> {
  const denied = checkPasscode(input.passcode);
  if (denied) return { error: denied };
  const name = input.name.trim().slice(0, 120);
  if (!name) return { error: "Give the segment a name." };
  const row = {
    name,
    description: input.description.trim().slice(0, 500) || null,
    activation_play: input.activationPlay.trim().slice(0, 500) || null,
    channel: input.channel === "sms" ? "sms" : "email",
    criteria: sanitizeCriteria(input.criteria),
    updated_at: new Date().toISOString(),
  };
  try {
    const sb = supabaseAdmin();
    if (input.id) {
      const { error } = await sb.from("segment").update(row).eq("segment_id", input.id).eq("is_preset", false);
      if (error) throw new Error(error.message);
      revalidatePath("/segments");
      return { id: input.id };
    }
    const { data, error } = await sb.from("segment").insert(row).select("segment_id").single();
    if (error) throw new Error(error.message);
    revalidatePath("/segments");
    return { id: data.segment_id };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function deleteSegment(id: number, passcode?: string): Promise<{ error?: string }> {
  const denied = checkPasscode(passcode);
  if (denied) return { error: denied };
  const { error } = await supabaseAdmin().from("segment").delete().eq("segment_id", id).eq("is_preset", false);
  if (error) return { error: error.message };
  revalidatePath("/segments");
  return {};
}
