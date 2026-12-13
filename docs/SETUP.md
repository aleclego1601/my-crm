# Setup, architecture and security (technical)

The one-page summary for the business is the [README](../README.md). This file is for whoever runs or changes the code.

**Stack:** Next.js + Tailwind CSS + Supabase (Postgres) on Vercel · no login · all data synthetic.

## Run it

```bash
npm install
cp env.example .env.local      # fill in the Supabase URL and keys
# Supabase > SQL Editor: paste supabase/schema.sql and Run
npm run generate               # writes data/*.csv and data/DEFECTS.md (already included)
npm run ingest                 # loads the CSVs and resolves identities (about 700 rows, a few seconds)
npm test                       # normalisation, identity rule, lifecycle, segments, journey, contact rules, campaigns
npm run dev                    # http://localhost:3000
```

All derived numbers use a **reference date** (default 12 Dec 2026, editable on the Overview) so the scenarios stay stable.

## Architecture

```
 source_grooming ─┐   (raw, untouched)
 source_daycare  ─┼──▶ person_source_link ──▶ person_core (person_id P-001, merged_into_person_id)
 source_web_lead ─┘    match_method +             │
                       review_status              ├──▶ dog           (dog_id D-001 → person_id)
                                                  ├──▶ interaction   (lead / grooming / daycare)
                                                  ├──▶ consent_event (every answer, latest wins)
                                                  ├──▶ suppression, merge_log
                                                  └──▶ campaign_message (what we sent, or held_out)
 VIEW person = person_core + live derived attributes + value_decile + consent + is_reachable
 lib/lifecycle.ts → 5 stages · segment (JSON rule) evaluated live · lib/trigger.ts welcome journey · lib/contact-policy.ts
```

| Layer | Where |
|---|---|
| Tables, views, merge / undo functions | `supabase/schema.sql` |
| Normalisation (pure, tested) | `lib/normalize.ts`, `lib/sources.ts` |
| Identity rule (pure, tested) | `lib/resolve.ts` |
| Ingest: raw row → person, dog, link, interaction, consent; exact duplicates | `lib/pipeline.ts` (used by `npm run ingest` **and** by the app) |
| Lifecycle, segments, journey, contact rules (pure, tested) | `lib/lifecycle.ts`, `lib/segments.ts`, `lib/trigger.ts`, `lib/contact-policy.ts` |
| Every write (server only, secret key) | `app/actions.ts` |
| Campaigns: recipients, templates, email delivery | `lib/campaigns.ts`, `app/segments/send`, `app/segments/campaigns` |
| Synthetic data and its answer key | `scripts/generate-data.ts` → `data/*.csv`, `data/DEFECTS.md` |

The app has five tabs: **Overview**, **Contacts & Dogs** (25 per page), **Identity & Sources**, **Segments & Activation**, **Interactions**.

## Sending messages

| Delivery | How |
|---|---|
| Demo mode (default) | Nothing leaves the CRM: the data is invented. Messages are recorded per person. |
| Test inbox | Set `RESEND_API_KEY` and `EMAIL_TEST_RECIPIENT` in Vercel. Emails really go out through Resend, always to your own inbox, with the intended customer in the subject. A public demo without login must never email arbitrary addresses. |
| Outlook / mail app | "Open in Outlook" opens your mail app with the audience in BCC. |
| WhatsApp | Each WhatsApp/SMS recipient gets a click-to-chat link with the text ready. |

## Security

- `.env.local` is never committed. The secret / service role key is only read in `lib/supabase/admin.ts` (marked `server-only`). Nothing secret is named `NEXT_PUBLIC_`.
- Pages read with the public key, which Row Level Security limits to SELECT. Writes go through server actions.
- No login: anyone can try every action, which is acceptable only because every person, email (`example.com`) and phone is invented.
