# Data model

All tables live in `supabase/schema.sql`. Raw sources are text, exactly as received. Everything derived is a view or a pure function, never typed by hand.

## Raw sources (never modified)

| Table | Fields from the spec | Added (why) |
|---|---|---|
| `source_grooming` | raw_grooming_id, client_name, phone, email, dog_name, breed, service_detail, requested_at, appointment_at, amount_eur, channel | booking_status (to know completed vs scheduled/cancelled/no-show), postal_code (location), marketing_consent + consent_channel (consent asked at reception) |
| `source_daycare` | raw_daycare_id, owner_name, phone, dog_name, breed, requested_at, check_in_at (drop-off), check_out_at (pick-up, same day), amount_eur, channel | same four. **No email column**: daycare books by phone and WhatsApp, so this source can only match by phone (the brief asks for one source like this) |
| `source_web_lead` | raw_lead_id, contact_name, phone, email, dog_name, interest_service, postal_code, submitted_at, consent_given | consent_channel |

If booking_status is empty it is inferred from the date against the reference date (future = scheduled, past = completed).

## Core

| Table | Key | Notes |
|---|---|---|
| `person_core` | `person_id` (P-001, minted) | golden record: full_name, name_norm, email_norm, phone_norm, postal_code, `merged_into_person_id` |
| `dog` | `dog_id` (D-001) → person_id | dog_name, dog_name_norm, breed, size_or_age, care_notes, grooming_notes, vaccine_status, `original_person_id` (for undo) |
| `person_source_link` | `link_id` (L-0001) | person_id, source_name, source_row_id (unique), match_method (exact_email, exact_phone, probable_name_dog, cross_check_review, new_person, **exact_duplicate**), review_status, resolved_at; plus candidate_person_id (step 2), original_person_id, review_note, decided_at. An `exact_duplicate` row (identical to an earlier row except its id) is linked but creates no visit, dog or consent |
| `interaction` | `interaction_id` (I-0001) | person_id, dog_id, type, booked_at, occurred_at, ended_at, duration_units (always 1 for a daycare day), status, amount_eur, channel; plus source_name/source_row_id (`manual` when added in the app) |
| `consent_event` | serial | every answer with date and source; the latest one is the current consent |
| `suppression` | serial | by person, email or phone; lifted_at keeps history |
| `merge_log` | serial | survivor, merged id, reason, survivor's record before the merge, undone_at |
| `segment` | serial | name, description, action, criteria JSON |
| `campaign` | serial | a message sent from the CRM: segment or journey, subject, body, delivery mode |
| `campaign_message` | serial | one row per person: channel, address, status (sent / logged / failed / held_out). Follows the person on merge and undo |
| `crm_settings` | id = 1 | reference_date |
| `postal_area` | postal_code | district_or_city |

## The `person` view (spec fields)

person_id, merged_into_person_id, full_name, name_norm, email_norm, phone_norm, postal_code, district_or_city, lifecycle_stage, consent_marketing, consent_channel, consent_updated_at, suppressed_flag, suppression_reason, is_reachable, grooming_count, daycare_count, total_visits, total_spend_eur, recency_days, has_future_booking, last_lead_at, lead_recency_days (days since the latest web lead), lead_interest (grooming / daycare, from the latest lead).

- Counts, spend and recency use **completed** interactions only; leads are not visits.
- `lifecycle_stage`: the spec's simple field, prospect (0 visits), lapsed (last visit > 365 days), first_time (1 visit), repeat (2+). The CRM screens use the five marketing stages computed from the view in `lib/lifecycle.ts` (New Leads, New Customers, Loyals, Champions, At Risk).
- `value_decile`: 1 to 10 among active customers (visited in the last 270 days) by total spend; 1 = top 10 % = Champions.
- `has_future_booking`: a scheduled interaction after the reference date.

## Functions

- `merge_persons(survivor, loser, reason)`: same-name dogs become one, every row moves, gaps in the golden record are filled, loser keeps `merged_into_person_id`.
- `unmerge_person(loser)`: moves back everything whose `original_person_id` is the loser and restores the survivor's record.
- `move_source_row(...)`: moves one raw row (link, interaction, consent, dog) to another person: used to separate crossed data.

## Two business lines
Barkwell has two lines that answer two different needs: **grooming** (hygiene and looks, every 4 to 8 weeks) and **daycare** (exercise and company while the owner works, often weekly). The hotel was dropped on purpose: daycare is more frequent, so it produces more data per customer, and the day-21 journey fits a habit that repeats.

## Synthetic data
`scripts/generate-data.ts` writes 21 named scenarios (one case each) plus 110 background customers with defects put in on purpose: phone formats, name and email variants, DD/MM dates, empty and invalid emails, a second work email, partners sharing a phone, probable name + dog matches, phones typed in the name field, and rows exported twice. Every defect is counted while it is written into `data/DEFECTS.md`, the answer key the ingest is checked against (137 people and 15 exact duplicates expected and obtained). Every attribute and segment keeps the two lines apart: `grooming_count` and `daycare_count`.
