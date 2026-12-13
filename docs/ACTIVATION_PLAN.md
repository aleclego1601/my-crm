# Activation plan

## The lifecycle: five stages, every person in exactly one

Defined in `lib/lifecycle.ts`. Grooming and daycare are two different needs, so they are counted apart. `is_reachable` is always required before anyone is contacted.

| Stage | Rule | Why | Action | Success |
|---|---|---|---|---|
| New Leads | no visit yet; segment also needs lead ≤ 30 days, nothing booked, no open identity review | Asked, never came | Welcome email with a first-visit offer for the service they asked about ({service}) and a free nail trim. **The only discount in the CRM**: they are prospects, the brief allows an incentive only there | % who complete a first visit within 30 days of the lead |
| New Customers | visited, grooming ≤ 1 AND daycare ≤ 1, last visit ≤ 270 days | Came once, the habit is not there yet | **Welcome journey** (below), no manual send | Second-booking rate, activated vs control |
| Loyals | repeat customer (2+ visits in at least one line), not in the top 10 %; the segment targets those who use ONE line only | Trust us, but are not the top spenders | Cross-sell the other line ({usual_service} / {other_service}) | First visit in the other line |
| Champions | top 10 % (decile 1) of active customers by total spend, `value_decile` in the `person` view | The most valuable families, whatever line they use | Priority booking for busy daycare weeks and pre-holiday grooms. **No discount** | Bookings of the priority dates |
| At Risk | has visited, last visit > 270 days ago (wins over every other stage); segment also needs nothing booked | Gone quiet | ONE reactivation message, "We miss {dog_name}", no discount | Any visit within 60 days. **Defined stop:** no visit 60 days after the message → "Apply the stop" adds them to the suppression list and the CRM never writes to them again |

On the synthetic data (137 people, reference date 12 Dec 2026): New Leads 15, New Customers 22, Loyals 61, Champions 10, At Risk 29. Reachable in each preset segment: New Leads 3 of 6, Loyals 24 of 42, Champions 6 of 10, At Risk 19 of 29. The named scenarios are still there: Clara Soto (P-133) is a lead without consent, Marta Gil's web lead (P-130) waits for identity review, Sergio Castillo (P-085) unsubscribed, Carmen Ruiz (P-053) has no consent.

## Welcome journey for New Customers

- **Event:** the person's first completed visit ever, in either line.
- **Timing by line**, matched to how often each need comes back:
  - daycare first → message on **day 21** (a weekly or fortnightly habit: three weeks without coming back means it has not stuck);
  - grooming first → message on **day 42** (a coat needs the next groom after about six weeks; writing earlier would be too soon).
- **Entry:** on that day, if reachable and no second booking has been made (in either line).
- **Excluded:** not reachable, merged person_ids, anyone who booked again before the day.
- **Control:** 20 % held out (person_id number divisible by 5: deterministic, nobody changes group), 80 % activated.
- **Messages, no discount** (they already paid once; a discount here would teach them to wait for one): daycare "How did {dog_name} enjoy daycare?", the play group and carers are the same and the first-day notes are on file; grooming "Time for {dog_name}'s next groom?", same groomer and the style notes from last time.
- **Success:** second-booking rate within 30 days of entry, activated vs control, shown per line.

On the synthetic data: daycare 4 entered, 1 waiting, 3 left out, 2 of 3 measurable customers booked again; grooming 3 entered, 2 waiting, 3 left out, 1 of 2 booked again. Nobody has landed in the control group yet (it is fixed by person_id), so the effect cannot be measured: with about seven new customers a month the journey needs several months of data before activated vs control means anything. Named scenarios: Nuria Vidal (P-126) is the daycare message to send, Lucas Vera (P-117) the grooming one, Inés Ramos (P-125) waits for day 42.

## Contact rules (no overlapping or repeated messages)
Implemented once in `lib/contact-policy.ts` and used by the counts, the send buttons, the send page, the server action and the CSV export.

1. **1 message every 30 days** per person, counting every segment campaign and the journey together. Held-out (control) and failed messages do not count.
2. **Never the same message twice:** a person never gets the same segment's message again; the journey message goes once per person.
3. **The journey goes first:** whoever is waiting for their journey day (21 or 42) or is inside the journey's 30-day window (activated or control) gets no segment message meanwhile. The timing stays right and the control group stays clean.
4. **Priority when someone fits several:** Journey > New Leads > At Risk > Loyals > Champions > custom segments.
5. **Reactivation stop:** whoever ignored the At Risk message for 60 days is suppressed and gets nothing more (hold code `reactivation_stop`).

The screen shows who is waiting, with the reason and the next possible date; each person's page shows when they can be contacted again.

Because the five stages are exclusive, two preset segments can never claim the same person, and the journey only covers New Customers (days 21 to 72 after a first visit), so it never meets At Risk (more than 270 days). Rules 3 and 4 still protect custom segments that you create yourself.
