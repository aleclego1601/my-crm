# Activation plan

## The lifecycle: five stages, every person in exactly one

Defined in `lib/lifecycle.ts`. Grooming and daycare are two different needs, so they are counted apart. `is_reachable` is always required before anyone is contacted.

| Stage | Rule | Why | Action | Success |
|---|---|---|---|---|
| New Leads | no visit yet; segment also needs lead ≤ 30 days, nothing booked, no open identity review | Asked, never came | Welcome email with a first-visit offer for the service they asked about ({service}) and a free nail trim | % who complete a first visit within 30 days of the lead |
| New Customers | visited, grooming ≤ 1 AND daycare ≤ 1, last visit ≤ 270 days | Came once, the habit is not there yet | **Welcome journey** (below), no manual send | Second-booking rate, activated vs control |
| Loyals | (grooming ≥ 2 AND daycare = 0) OR (daycare ≥ 2 AND grooming = 0) | Trust us for one need only | Cross-sell the other line ({usual_service} / {other_service}) | First visit in the other line |
| Champions | grooming ≥ 1 AND daycare ≥ 1 AND one of them ≥ 2 | Use both lines and repeat: the most valuable families | Priority booking for busy daycare weeks and pre-holiday grooms. **No discount** | Bookings of the priority dates |
| At Risk | has visited, last visit > 270 days ago (wins over every other stage); segment also needs nothing booked | Gone quiet | Reactivation: "We miss {dog_name}" | Any visit within 60 days |

On the synthetic data (21 people): New Leads 4 (2 can get the welcome now; Clara has no consent, Marta Gil P-018 waits while her identity review is open), New Customers 9, Loyals 3 (Pablo through grooming, Elena through daycare; Sergio unsubscribed), Champions 3 (Carmen has no consent), At Risk 2.

## Welcome journey for New Customers

- **Event:** the person's first completed visit ever, in either line.
- **Timing by line**, matched to how often each need comes back:
  - daycare first → message on **day 21** (a weekly or fortnightly habit: three weeks without coming back means it has not stuck);
  - grooming first → message on **day 42** (a coat needs the next groom after about six weeks; writing earlier would be too soon).
- **Entry:** on that day, if reachable and no second booking has been made (in either line).
- **Excluded:** not reachable, merged person_ids, anyone who booked again before the day.
- **Control:** 20 % held out (person_id number divisible by 5: deterministic, nobody changes group), 80 % activated.
- **Messages:** daycare "How did {dog_name} enjoy daycare?" + second day half price within 30 days; grooming "Time for {dog_name}'s next groom?" + free nail trim within 30 days.
- **Success:** second-booking rate within 30 days of entry, activated vs control, shown per line.

On the synthetic data (reference date 12 Dec 2026): daycare 4 entered (3 activated, 1 control), 1 waiting, 2 excluded, activated 2/2 converted, control 0/1; grooming 1 entered (Lucas, to send), 1 waiting (Inés, day 42 on 24 Dec). With so few people this only proves the mechanics.

## Contact rules (no overlapping or repeated messages)
Implemented once in `lib/contact-policy.ts` and used by the counts, the send buttons, the send page, the server action and the CSV export.

1. **1 message every 30 days** per person, counting every segment campaign and the journey together. Held-out (control) and failed messages do not count.
2. **Never the same message twice:** a person never gets the same segment's message again; the journey message goes once per person.
3. **The journey goes first:** whoever is waiting for their journey day (21 or 42) or is inside the journey's 30-day window (activated or control) gets no segment message meanwhile. The timing stays right and the control group stays clean.
4. **Priority when someone fits several:** Journey > New Leads > At Risk > Loyals > Champions > custom segments.

The screen shows who is waiting, with the reason and the next possible date; each person's page shows when they can be contacted again.

Because the five stages are exclusive, two preset segments can never claim the same person, and the journey only covers New Customers (days 21 to 72 after a first visit), so it never meets At Risk (more than 270 days). Rules 3 and 4 still protect custom segments that you create yourself.
