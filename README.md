# Barkwell CRM: dog grooming & dog daycare

**Live CRM:** `https://YOUR-PROJECT.vercel.app` (replace after deploying) · **Stack:** Next.js + Tailwind CSS + Supabase (Postgres) on Vercel · no login

> All data is synthetic. Every person, dog, email (`example.com`) and phone number is invented.

## Why a single source of truth

A dog grooming salon and dog daycare (two separate business lines, two different needs) needs a single source of truth because the same family books one-off baths and single daycare days through different channels (reception/POS, the web form or WhatsApp/bookings), typing their name or phone number differently each time. Without it, the business believes it has more customers than it really has, cannot see which grooming customers have never tried daycare (or which daycare customers have never had a groom), sends communications without being clear about consent or the valid channel, and loses key context about the dog (such as vaccines, allergies, reactivity or grooming preferences) when the dog changes service or staff member.

## Architecture

```
 source_grooming ───────┐   (raw, untouched)
 source_daycare ──┼──▶ person_source_link ──▶ person_core (person_id P-001, merged_into_person_id)
 source_web_lead ───────┘    match_method +              │
                             review_status               ├──▶ dog          (dog_id D-001 → person_id)
                                                         ├──▶ interaction  (lead / grooming / daycare)
                                                         ├──▶ consent_event (every answer, latest wins)
                                                         ├──▶ suppression, merge_log
                                                         └──▶ campaign_message (what we sent, or held_out)
 VIEW person = person_core + live derived attributes + lifecycle + consent + is_reachable
 segment (JSON rule) ──evaluated live──▶ Segments & Activation · journey trigger (lib/trigger.ts)
```

| Layer | Where |
|---|---|
| Tables, views, merge / undo functions | `supabase/schema.sql` |
| Normalisation (pure, tested) | `lib/normalize.ts`, `lib/sources.ts` |
| Identity rule (pure, tested) | `lib/resolve.ts` |
| Ingest: raw row → person, dog, link, interaction, consent | `lib/pipeline.ts` (used by `npm run ingest` **and** by the app) |
| Segments and trigger (pure, tested) | `lib/segments.ts`, `lib/trigger.ts` |
| Every write (server only, secret key) | `app/actions.ts` |
| Campaigns: recipients, templates, email delivery | `lib/campaigns.ts`, `app/segments/send`, `app/segments/campaigns` |
| Synthetic data | `scripts/generate-data.ts` → `data/*.csv` |

The app has exactly five tabs: **Overview**, **Contacts & Dogs**, **Identity & Sources**, **Segments & Activation**, **Interactions**.

## Identity rule

0. **Normalise** without touching the raw row: `email_norm` lower case, no spaces; `phone_norm` `+34XXXXXXXXX`; `name_norm` and `dog_name_norm` lower case, no accents, single spaces, no titles (Sr., Sra.…).
1. **exact_email**, else **exact_phone**, against an active person → `auto_linked`.
2. **probable_name_dog**: no email/phone match, but name + dog match → new person_id, `needs_review` (confirm = merge).
3. **cross_check_review**: email/phone matches but the holder's first name is different (a partner using the same phone) → linked provisionally, `needs_review` (confirm or separate).
4. **new_person**: nothing matches → a new person_id is minted and counted.

Merges never delete: the merged id keeps `merged_into_person_id`. Every merge and review decision can be undone in the app.

Result on the synthetic data: **49 raw rows (25 grooming, 21 daycare days, 4 web leads) → 19 person_ids** (25 exact_email, 4 exact_phone, 18 new_person, 1 probable_name_dog, 1 cross_check_review).

## Consent and reachability

`is_reachable` = consent_marketing AND not suppressed AND not merged AND a valid address for the consented channel (email → email_norm; whatsapp_sms → phone_norm; social_ads → either). Unreachable people keep their full history but never appear in an audience, an export or the trigger.

## Segments (live rules) and journey trigger

| Segment | Rule (always plus `is_reachable`) | Action |
|---|---|---|
| Champions | grooming_count > 3, daycare_count ≥ 1, recency_days ≤ 180 | Priority booking / early access, no discount |
| Loyals | (grooming_count ≥ 2 AND daycare_count = 0) OR (daycare_count ≥ 2 AND grooming_count = 0), recency_days ≤ 180 | Cross-sell the other line: groomers get a first daycare day, daycare customers get a first grooming session |
| At Risk | total_visits = 1, recency_days > 270, no future booking | Reactivation |
| New Leads | lifecycle_stage = prospect, web lead in the last 30 days, no future booking, no open identity review | Welcome email with a first-visit offer for the service they asked about. Success = % who complete a first visit within 30 days |

**Trigger: after a first daycare day with no second booking (day 21).** Event: a daycare day becomes completed. Entry on day 21 if reachable, exactly 1 completed daycare day, no second booking, no future booking. Excluded: unreachable, merged, already booked again. Control: 20 % (person_id number divisible by 5). Success: second-booking rate within 30 days, activated vs control. Full plan: [`docs/ACTIVATION_PLAN.md`](docs/ACTIVATION_PLAN.md).

**Contact rules.** One message per person every 30 days (segments and journey together), never the same message twice, the journey goes first, and priority Journey > New Leads > At Risk > Loyals > Champions. Who is waiting, why and until when is shown on screen. Code: `lib/contact-policy.ts`.

## Sending messages from the CRM

Every segment and the journey have a **Write & send** button. The CRM proposes a text that matches the segment's action, personalises it (`{first_name}`, `{dog_name}`), and sends it only to people who can be contacted, each on their consented channel. Every message is stored in `campaign_message` and shown in the customer's profile; the journey's control group is stored as `held_out` and never contacted.

| Delivery | How |
|---|---|
| Demo mode (default) | Nothing leaves the CRM: the data is invented. Messages are recorded per person. |
| Test inbox | Set `RESEND_API_KEY` and `EMAIL_TEST_RECIPIENT` in Vercel. Emails are really sent through Resend, always to your own inbox, with the intended customer in the subject. A public demo without login must never email arbitrary addresses. |
| Outlook / mail app | "Open in Outlook" opens your mail app with the audience in BCC. |
| WhatsApp | Each WhatsApp/SMS recipient gets a click-to-chat link with the text ready. |

## Run it

```bash
npm install
cp env.example .env.local      # fill in the Supabase URL and keys
# Supabase > SQL Editor: paste supabase/schema.sql and Run
npm run generate               # writes data/*.csv (already included)
npm run ingest                 # loads the CSVs and resolves identities
npm test                       # normalisation, identity rule, segments, trigger, campaigns
npm run dev                    # http://localhost:3000
```

All derived numbers use a **reference date** (default 12 Dec 2026, editable on the Overview) so the scenarios stay stable.

## Security

- `.env.local` is never committed. The secret / service role key is only read in `lib/supabase/admin.ts` (marked `server-only`).
- Pages read with the public key, which Row Level Security limits to SELECT. Writes go through server actions.
- No login and no passcode: anyone can try every action (the data is synthetic). If you set `ADMIN_PASSCODE` in Vercel for the old version, you can delete it: it is no longer read.

## More

[`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) · [`docs/ACTIVATION_PLAN.md`](docs/ACTIVATION_PLAN.md) · [`docs/AI_LOG.md`](docs/AI_LOG.md)
