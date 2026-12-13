# Barkwell CRM: one customer view for a dog grooming salon and a dog daycare

**Live CRM:** `https://YOUR-PROJECT.vercel.app` (replace after deploying) · All data is synthetic: every person, dog, email (`example.com`) and phone is invented. Setup and code: [docs/SETUP.md](docs/SETUP.md).

## The problem

Barkwell has two lines that answer two different needs: **grooming** (every 4 to 8 weeks) and **daycare** (often weekly). The same family books through reception, WhatsApp and the web form, and types its name, email or phone differently each time. Daycare does not even ask for an email. So the business thinks it has more customers than it has, cannot see who uses one line but not the other, and cannot tell who has agreed to hear from it.

## The model

```
 3 raw sources (never edited)          one person_id per human           what the person did / agreed
 grooming · daycare (phone only) ──▶ person_source_link ──▶ person ──▶ dogs · visits · consent · messages sent
 · web leads                           (how each row was matched)
```

## The identity rule, and what it did to 702 raw rows

| Step | Rule | Rows |
|---|---|---|
| 0 | Clean without touching the raw row (email lower case, phone to +34…, names without accents or titles). The same row exported twice is linked once and not counted again | 15 exact duplicates |
| 1 | Same email, else same phone, as a known person → linked automatically | 148 by email · 395 by phone |
| 2 | Different contact but same name and same dog → kept apart, waits for a human | 3 |
| 3 | Same phone or email but another first name (a partner) → linked provisionally, waits for a human | 7 |
| 4 | Nothing matches → new person | 134 |

**702 rows → 137 people** (rows overstate customers 5×). The answer key in [`data/DEFECTS.md`](data/DEFECTS.md) lists every defect put into the data on purpose and predicts 137 people and 15 duplicates: both match.

## Data quality (live on the Overview)

| Number | Value |
|---|---|
| Raw rows that were duplicates of an existing person | 565 / 702 (80 %) |
| People with a usable email | 89 / 137 (65 %) |
| People with marketing consent | 100 / 137 (73 %) |
| People we may contact (consent, not suppressed, valid address for that channel) | 87 / 137 (64 %) |
| Raw rows waiting for human review | 10 / 702 (1 %) |
| People with no visit in 24 months | 15 / 137 (11 %) |

## Activation: five stages, everyone in exactly one

| Stage | People | Rule | Action |
|---|---|---|---|
| New Leads | 15 | asked on the web, no visit | Welcome with a free nail trim (the only discount: they are prospects) |
| New Customers | 22 | one visit per line at most | **Automatic welcome journey**: daycare message on day 21, grooming on day 42, no discount, 20 % control group |
| Loyals | 61 | repeat customers outside the top 10 % | Cross-sell the line they do not use |
| Champions | 10 | top 10 % by spend | Priority booking for busy dates, no discount |
| At Risk | 29 | no visit in 9 months | One reactivation message. No visit 60 days later: suppressed |

Contact rules stop overlaps: one message per person every 30 days, never the same one twice, the journey first. Journey so far: 2 of 3 daycare and 1 of 2 grooming customers who got the message booked again; nobody has landed in the control group yet, so the effect cannot be measured.

## What I'd build next

1. Run the journey for several months before reading the result: with about seven new customers a month, the control group is too small.
2. Ask daycare for an email at drop-off, with consent: it is the source that is hardest to match and to reach.
3. A weekly review routine for the identity queue, so provisional people do not pile up.
4. Connect the real booking tools instead of CSV exports, and add a login before any real customer data goes in.
