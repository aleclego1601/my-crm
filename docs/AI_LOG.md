# AI log

> **Template.** The brief marks whether *you* were steering the AI. Rewrite this in your own words, keep only
> what you actually checked, and add what happens while you deploy and test. Half a page is enough.

## 1. What I asked for and got straight away

- A first version of the data model adapted from the padel club example (three kinds of table, link table, `merged_into`).
- Normalisation functions with unit tests (`lib/normalize.ts`, `tests/normalize.test.ts`).
- The screens (contacts, contact detail, segments, data quality) in Next.js + Tailwind.

## 2. What it got confidently wrong, and how it was caught

These really happened while the AI was building this project:

- **It said 12 people had two emails on the same phone; the routine found 10 merges.** The evaluation script
  (`npm run evaluate`) showed the gap. Cause: the generator also gave the "second email" to customers who had only
  one booking (so there was no first email to merge with), and in one case a later defect removed the phone from
  that row. The generator was fixed to count only the cases that really create a second identity.
- **It reported 17 exact duplicates when it had injected 15.** Two "natural" duplicates appeared because the
  generator moved two grooming dates of the same dog onto the same weekday. Found by comparing the duplicate list
  with the defect list; fixed so only the deliberate duplicates exist.
- **The first version of the `contact_profile` view did not run** ("column contact_id specified more than once").
  Caught by loading `schema.sql` into a local Postgres before using it.
- **It wrote code for an older Next.js.** Next.js 16 enables Cache Components by default, and the navigation bar
  read the URL outside a `<Suspense>` boundary, so `next build` failed. Fixed by wrapping it; the AI then also had
  to restructure every page so that data loading and rendering are separate (lint rule `react-hooks/error-boundaries`).

## 3. What I wrote or fixed by hand

- **The business and the model were my decisions.** I chose a dog-care company with a shelter for
  abandoned dogs. When the AI asked how to fit the shelter in, I chose to treat adoption applicants
  as contacts in the same table as customers, with the adoption form as a fourth source, so the
  CRM can see the funnel from applicant to paying customer.
- **I kept the commit history honest.** Halfway through I wanted to copy all the remaining code in
  one go. I decided to apply it phase by phase with one commit each, because the history is part
  of what is marked and it is my undo button.
- **I fixed my own setup.** The Supabase "Connect" dialog showed install steps and different
  variable names (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) from the ones my code reads. I worked out
  which key goes in which variable and kept the secret key out of the browser and out of GitHub.
- [ ] **I checked the numbers myself.** I ran `npm run evaluate` and compared the result with
  `DEFECTS.md`: 1,827 rows, 372 real people, 403 contacts, 0 false merges. I then checked that the
  Data quality page on the live site shows the same figures.
- [ ] **I reviewed the identity queue by hand.** I opened both contacts of each of the 16 pass-4
  suggestions and compared dogs, microchips and visit dates. I found the 2 namesakes and marked
  them "Different people".

## 4. One thing I understand now that I did not before

The email is not who a customer is. It is one of several ways to find them. Of 1,827 records
arriving from four systems, only 403 were real people. The vet never had an email at all, and
some families used two. If I had used the email as the key, the same family would count as
several customers and the vet would have no customers. A number the CRM mints itself, plus a
link table that records which rule joined each row, is what lets me answer "why is this one
person?" weeks later, and undo the answer if it was wrong.
