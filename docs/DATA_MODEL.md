# Data model: Barkwell Canine Care CRM

## What is a customer?

A **person** (the human who pays, consents and receives messages), whether they have bought or not.
Prospects and customers live in the same `contact` table, told apart by a derived `lifecycle_stage`.
Dogs hang off the person: a dog does not consent, does not pay and has no email. Shelter applicants are
people too: an applicant is a prospect; an adopter who then books grooming is the funnel working.

## Tables

| Table | One row is | Key | Important fields |
|---|---|---|---|
| `source_bookings` | one booking, as it arrived | `booking_id` | owner_name, email, phone, city, dog, service, booked_at (yyyy-mm-dd), price, email & SMS opt-in |
| `source_vet` | one vet visit | `visit_id` | owner_full_name, mobile, city, dog, microchip, treatment, visit_date (dd/mm/yyyy), amount (decimal comma), next_due_date. **No email** |
| `source_shop` | one till ticket | `ticket_id` | customer_email, sold_at, product, amount. **No name, no phone** |
| `source_adoptions` | one adoption application | `application_id` | applicant_name, email, phone, city, shelter_dog_id, status, newsletter opt-in + confirmation |
| `contact` | one real person | `contact_id` (minted by the CRM) | first/last name, email_norm (unique), phone_norm, city, **merged_into → contact** |
| `contact_source_link` | one source row resolved into one person | `link_id`, unique (source_name, source_row_id) | contact_id, original_contact_id, match_pass, match_method, match_score, flagged, duplicate_of_row_id |
| `contact_identifier` | one email / phone / name+city seen on one source row | `identifier_id` | contact_id, kind, value_norm |
| `interaction` | one thing that happened | `interaction_id`, unique (source_name, source_row_id) | contact_id, occurred_at, type, service_line, amount_eur, channel, dog, next_due_at |
| `consent_record` | one opt-in / opt-out, per channel | `consent_id` | contact_id, channel, status, captured_at, confirmed_at |
| `review_queue` | one pass-4 suggestion | `review_id` | contact_id, candidate_contact_id, reason, status |
| `merge_log` | one merge | `merge_id` | survivor_id, merged_id, pass, reason, undone_at |
| `segment` | one audience **rule** | `segment_id` | channel, criteria (JSON) |
| `shelter_dog` | one shelter dog | `shelter_dog_id` | name, breed, size, intake_date, status |

## Relationships (said out loud)

- One contact has many interactions; one interaction belongs to exactly one contact.
- One contact has many source links; one source row resolves to **at most one** contact (unique constraint).
- Source tables never point at a contact. They are joined only through `contact_source_link`, because the join is a decision and decisions get recorded.
- One contact has many consent records; current consent = the most recent per channel (`contact_consent` view).
- A merged contact is never deleted: `merged_into` points at the survivor, so old references still resolve. `original_contact_id` on every link makes the merge reversible (`unmerge_contact`).
- One shelter dog has many applications; at most one is `adopted`.

## Derived attributes (views, never typed in)

`contact_profile`: first/last seen, days since last interaction, paid visits (all time and 12 months), lifetime and
12-month value, services used, lifecycle stage, RFM scores (1–5), value decile, value cluster, service persona,
next vaccination due, usual grooming weekday, current consent and reachability.

Lifecycle: **prospect** = never paid · **new customer** = 1 paid visit · **repeat** = 2+ paid visits · **lapsed** = no paid visit in 365 days.

## The identity rule

Normalisation first (`lib/normalize.ts`): email trimmed + lower-case (dots and +tags kept); phone to `+34XXXXXXXXX`
(anything else is null); name lower-case without accents or double spaces, for comparison only; both date formats
parsed; impossible values return null instead of being guessed.

| Pass | Rule | Confidence | Rows |
|---|---|---|---|
| 1 | Exact normalised email | High, automatic | 893 joined + 341 new people |
| 2 | No email, exact normalised phone pointing to one person | High, automatic | 513 |
| 3 | Same phone, different emails | Medium, merge and flag | 10 merges, 8 rows |
| 4 | Same normalised name + city, nothing else in common | Low, **review queue, no merge** | 16 |
| 5 | Nothing matched | Own contact, counted | 56 |

Rows are processed oldest first; a row resolved by one pass is never reconsidered; every resolution writes a link
row; the routine is idempotent (a second run creates nothing); a merge a human undid is never redone.
