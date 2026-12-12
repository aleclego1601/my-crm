# Barkwell CRM: one customer view for a dog-care business

**Live CRM:** `https://my-18kt4st5e-marketing-0ca2.vercel.app/`· **Stack:** Next.js + Tailwind CSS + Supabase (Postgres) on Vercel

> All data in this repository is invented. Names are random combinations, emails use the reserved
> `example.com / .org / .net` domains, phone numbers and microchips are random digits.

## The business

**Barkwell Canine Care** (Madrid, fictional) looks after dogs in five ways: **boarding**, **grooming**,
**daycare**, a **vet clinic** and a **pet shop**. It also runs a **shelter** for abandoned dogs and finds
them new families through an **adoption form**.

## The problem it solves

The same owner books grooming online with one email, pays at the shop with another, and is known at the vet
only by a mobile number. Each system has its own id and its own idea of who a customer is, so Barkwell cannot see
that these are one family. It cannot tell which grooming clients never use the vet, cannot remind owners when a
vaccination is due, risks emailing people who never consented, and cannot see whether shelter adopters go on to
become customers. Counting each system separately, it believes it has **1,827 customer records**; in reality it
has **403 people**. This CRM is the single source of truth: one CRM-minted id per person, every source row linked
to it with the rule that linked it, consent per channel, and audiences defined as live rules.

## The model in one picture

```
 source_bookings ─┐
 source_vet ──────┼──▶ contact_source_link ──▶ contact (contact_id minted by the CRM, merged_into → survivor)
 source_shop ─────┤     (which rule, which score)        │
 source_adoptions ┘                                      ├──▶ interaction      (everything that happened)
                                                         ├──▶ consent_record   (opt-in / opt-out per channel)
                                                         ├──▶ contact_identifier (every email / phone seen)
                                                         └──▶ review_queue     (pass-4 suggestions)
 segment (criteria JSON) ──reads only──▶ audience_email / audience_sms (consent enforced in the view)
```
Full description: [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) and the **Data model** page in the app.

## The identity rule in five lines

1. **Same normalised email** → same person (automatic).
2. **No email, same normalised phone** as exactly one person → same person (automatic).
3. **Two emails share one phone** → merged, oldest id survives, merge flagged and logged (reversible).
4. **Only name + city match** → own contact **and a review queue item; never merged automatically** (namesakes exist).
5. **Nothing matched** → own contact, counted.

Counts on the synthetic data (run `npm run evaluate` to reproduce):

| Pass | Source rows |
|---|---|
| 1 · joined an existing person on email | 893 |
| 1 · new email, new person minted | 341 |
| 2 · joined on phone (no email) | 513 |
| 3 · joined on phone after a flagged merge | 8 (plus **10 contacts merged**) |
| 4 · sent to human review | 16 |
| 5 · nothing matched | 56 |
| **Total** | **1,827 rows → 403 people** |

Checked against the ground truth written by the data generator: **0 false merges**. 31 extra contacts remain,
each explained: 12 families the vet knows only by phone and the shop only by email (no shared key exists),
13 in the review queue (changed or invalid phone), 5 `+tag` emails we deliberately do not strip, 1 split twice.
Of the 16 review suggestions, 14 are the same person and **2 are namesakes**: the reason pass 4 never merges alone.

## The six data-quality numbers

As computed on 4 Dec 2026 (they are live: recency-based ones move with time).

| Number | Value | Of |
|---|---|---|
| Contacts with a usable email | 331 (82.1%) | 403 contacts |
| Contacts with consent (any channel) | 266 (66.0%) | 403 contacts |
| Duplicates found and merged | 1,424 (77.9%) | 1,827 source rows |
| Source rows left unresolved (pending review) | 16 (0.9%) | 1,827 source rows |
| No interaction in 24 months | 52 (12.9%) | 403 contacts |
| Reachable on no channel | 139 (34.5%) | 403 contacts |

## Activation

Two working segments and one journey trigger, specified in [`docs/ACTIVATION_PLAN.md`](docs/ACTIVATION_PLAN.md)
and live on the **Activation plan** page: cross-sell *“Groomed with us, never seen by our vets”*, reactivation
*“No visit in 9 months”*, and the *second-visit onboarding* journey with a 10% hold-out. Consent cannot be switched
off: segments can only read the `audience_email` / `audience_sms` views. Exports contain only id, first name and
the channel address.

## What we would build next

1. Ask for an email at the vet desk (digital vaccination card) to close the 12-family gap with no shared key.
2. Use the dog's microchip as a second matching key between vet and bookings.
3. Send the journeys through an email tool and write the results back as interactions to measure lift vs. control.

## Run it

```bash
npm install
npm run generate   # (re)creates data/*.csv: deterministic
npm test           # unit tests of the normalisation functions
npm run evaluate   # identity rule vs. ground truth, in memory
npm run ingest     # loads the CSVs into Supabase and resolves identities (needs .env.local)
npm run dev        # http://localhost:3000
```

Environment variables (see `env.example`): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY` (server only), optional `ADMIN_PASSCODE` to protect review decisions and segment edits.

## Repository map

| Path | What |
|---|---|
| `supabase/schema.sql` | Every table, view, grant and the merge / unmerge functions |
| `lib/normalize.ts` | Email, phone, name, date, amount normalisation (pure, return null instead of guessing) |
| `lib/resolve.ts` | The identity rule (five passes) |
| `lib/pipeline.ts`, `scripts/ingest.ts` | CSV → Supabase → resolution, idempotent |
| `lib/segments.ts` | Segment criteria, always applied on top of the consent views |
| `scripts/generate-data.ts` | Synthetic data with injected defects; `data/ground_truth/DEFECTS.md` lists them |
| `app/` | The screens |
| `docs/` | Data model, activation plan, AI log |
