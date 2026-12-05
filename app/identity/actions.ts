"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { supabaseAdmin, checkPasscode } from "@/lib/supabase/admin";

const back = (msg: string): never => redirect(`/identity?msg=${encodeURIComponent(msg)}#review`);

/** A human confirmed the pass-4 suggestion: merge the row's contact into the candidate. */
export async function approveReview(formData: FormData) {
  const denied = checkPasscode(formData.get("passcode"));
  if (denied) back(denied);
  const reviewId = Number(formData.get("review_id"));
  const sb = supabaseAdmin();
  const { data: r, error } = await sb.from("review_queue").select("*").eq("review_id", reviewId).eq("status", "pending").single();
  if (error || !r) back("Review item not found or already decided.");
  const { error: mErr } = await sb.rpc("merge_contacts", {
    p_survivor: r!.candidate_contact_id,
    p_loser: r!.contact_id,
    p_pass: 4,
    p_reason: `manual review: ${r!.reason}`,
    p_flagged: false,
  });
  if (mErr) back(mErr.message);
  await sb.from("review_queue").update({ status: "merged", decided_at: new Date().toISOString() }).eq("review_id", reviewId);
  revalidatePath("/", "layout");
  back(`Merged #${r!.contact_id} into #${r!.candidate_contact_id}. #${r!.contact_id} still exists and points at #${r!.candidate_contact_id}.`);
}

export async function rejectReview(formData: FormData) {
  const denied = checkPasscode(formData.get("passcode"));
  if (denied) back(denied);
  const reviewId = Number(formData.get("review_id"));
  const { error } = await supabaseAdmin().from("review_queue").update({ status: "rejected", decided_at: new Date().toISOString() }).eq("review_id", reviewId);
  if (error) back(error.message);
  revalidatePath("/identity");
  back("Suggestion rejected: they stay two different people.");
}

/** Reverse a merge, using the original_contact_id kept on every link row. */
export async function undoMerge(formData: FormData) {
  const denied = checkPasscode(formData.get("passcode"));
  if (denied) back(denied);
  const loser = Number(formData.get("merged_id"));
  const { error } = await supabaseAdmin().rpc("unmerge_contact", { p_loser: loser });
  if (error) back(error.message);
  revalidatePath("/", "layout");
  back(`Merge undone: #${loser} is an active contact again with its own source rows.`);
}
