# Activation plan

Both segments are saved in the `segment` table as criteria (JSON) and run live on the **Segments** page.
Consent is enforced in the `audience_email` / `audience_sms` views, so it is not a criterion anyone can untick.

## Segment 1 · Cross-sell: “Groomed with us, never seen by our vets”

- **Data condition:** lifecycle new customer or repeat · has used grooming · has never used the vet · email consent + usable email.
- **Why:** “Care + vet” and “Full-service” families have the highest lifetime value; this audience is one step away.
- **Play:** first check-up offer, bookable on the same day as the dog's next grooming.
- **Success:** share with a vet visit within 90 days, vs. a 10% hold-out (contact_id ending in 0).

## Segment 2 · Reactivation: “No visit in 9 months”

- **Data condition:** no interaction of any kind in the last 270 days · email consent + usable email.
- **Play:** two emails maximum, personalised with the dog's name. **Stop rule:** anyone who ignores both is suppressed for 6 months.
- **Success:** any paid visit within 60 days, vs. hold-out.

## Journey trigger · Second-visit onboarding

| | |
|---|---|
| **Event that starts it** | A contact's first paid interaction (grooming, boarding, daycare, vet or shop) |
| **Who enters** | 30 days after that first visit, if there is no second paid visit yet, with email consent and a usable email |
| **Who is excluded** | No email consent (view) · anyone who books a second visit (exits immediately) · merged identifiers · shelter applicants who never paid (adoption journey instead) · anyone who already went through it |
| **Control group** | 10% hold-out, deterministic: `contact_id % 10 = 0`. They receive nothing |
| **Messages** | Day 30: “How was {dog}'s first visit?” + booking link · Day 45: a service the family has not tried · stop at day 60 |
| **How we know it worked** | Second paid visit within 60 days of entry: treatment rate minus control rate. If the difference is not positive, the journey is switched off |

## Other plays available as live segments

- **Vaccination due in the next 30 days** (SMS): reminder timed to the dog's real due date.
- **Adoption applicants who never bought** (email): new-adopter welcome pack, the one place a discount is justified.
- **VIP top 10% by value**: priority booking at Christmas and summer, no discount.
- **Re-permission**: email consent older than 24 months and never confirmed.

## Export

`/api/segments/export` produces a CSV with **contact_id, first_name and the channel address only**. No surname,
city, spend, dog or health data leaves the CRM: the campaign does not need them, and every extra field exported is
risk without benefit. The CSV row count equals the on-screen count because both run the same rule on the same view.
