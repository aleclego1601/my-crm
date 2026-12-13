/** Row shapes as the pages read them from Supabase (the `person` view and the tables). */
export interface Person {
  person_id: string;
  merged_into_person_id: string | null;
  full_name: string | null;
  name_norm: string | null;
  email_norm: string | null;
  phone_norm: string | null;
  postal_code: string | null;
  district_or_city: string | null;
  lifecycle_stage: "prospect" | "first_time" | "repeat" | "lapsed";
  consent_marketing: boolean;
  consent_channel: "email" | "whatsapp_sms" | "social_ads" | "none";
  consent_updated_at: string | null;
  suppressed_flag: boolean;
  suppression_reason: string | null;
  is_reachable: boolean;
  grooming_count: number;
  daycare_count: number;
  total_visits: number;
  total_spend_eur: number;
  recency_days: number | null;
  has_future_booking: boolean;
  last_visit_at: string | null;
  first_visit_at: string | null;
  source_count: number;
  dogs_count: number;
  open_reviews: number;
  last_lead_at: string | null;
  lead_recency_days: number | null;
  lead_interest: string | null;
  /** 1 = top 10 % of active customers by spend; null = not an active customer */
  value_decile?: number | null;
}

export interface Dog {
  dog_id: string;
  person_id: string;
  dog_name: string;
  dog_name_norm: string;
  breed: string | null;
  size_or_age: string | null;
  care_notes: string | null;
  grooming_notes: string | null;
  vaccine_status: string | null;
  merged_into_dog_id: string | null;
}

export interface Interaction {
  interaction_id: string;
  person_id: string;
  dog_id: string | null;
  type: "lead" | "grooming" | "daycare";
  booked_at: string | null;
  occurred_at: string;
  ended_at: string | null;
  duration_units: number | null;
  status: "completed" | "scheduled" | "cancelled" | "no_show";
  amount_eur: number | null;
  channel: "web_form" | "reception_tpv" | "phone_whatsapp" | null;
  detail: string | null;
  source_name: string;
  source_row_id: string;
}

export interface Link {
  link_id: string;
  person_id: string;
  source_name: string;
  source_row_id: string;
  match_method: "exact_email" | "exact_phone" | "probable_name_dog" | "cross_check_review" | "new_person" | "exact_duplicate";
  review_status: "auto_linked" | "needs_review" | "confirmed_match" | "separated_cross_data";
  candidate_person_id: string | null;
  original_person_id: string;
  review_note: string | null;
  resolved_at: string;
  decided_at: string | null;
}

export interface Segment {
  segment_id: number;
  name: string;
  description: string | null;
  action: string | null;
  criteria: Record<string, unknown>;
  is_preset: boolean;
}
