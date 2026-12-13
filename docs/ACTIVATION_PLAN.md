# Activation plan

## Segments (rules, counted live; is_reachable is always required)

| Segment | Rule | Why | Action | Channel |
|---|---|---|---|---|
| Champions | grooming_count > 3 AND daycare_count ≥ 1 AND recency_days ≤ 180 | Use two services and came recently: the most valuable families | Priority booking for the busiest daycare weeks and the pre-holiday grooms (Christmas, summer). **No discount** (they already pay full price) | Their consented channel |
| Loyals | is_reachable AND ((grooming_count ≥ 2 AND daycare_count = 0) OR (daycare_count ≥ 2 AND grooming_count = 0)) AND recency_days ≤ 180 | Repeat customers of ONE line: they trust us, but only for one thing | Cross-sell the other line: groomers get a first daycare day, daycare customers get a first grooming session. The message fills {usual_service} and {other_service} per person | Their consented channel |
| At Risk | total_visits = 1 AND recency_days > 270 AND has_future_booking = false | One visit, then nothing for 9 months | Reactivation message after the one-off visit | Their consented channel |
| New Leads | is_reachable AND lifecycle_stage = prospect AND lead_recency_days ≤ 30 AND has_future_booking = false AND open_reviews = 0 | Asked on the website in the last month and have not come in yet | Welcome email with a first-visit offer tailored to the service they asked about ({service}: grooming or daycare) and a free nail trim. **Success:** share of new leads who complete a first visit within 30 days of the lead | Their consented channel |

On the synthetic data: Champions 2 reachable of 3 (Carmen has no consent), Loyals 2 of 3 (Pablo through grooming, Elena through daycare; Sergio unsubscribed), At Risk 2 of 2, New Leads 2 of 3 (Clara has no consent; Marta Gil P-016 is left out while her identity review is open).

## Journey trigger: after a first daycare day with no second booking (day 21)

- **Event:** a daycare day becomes `completed` and it is the person's first one.
- **Entry (day 21 after that day):** is_reachable, exactly 1 completed daycare day, no second booking made, has_future_booking = false.
- **Excluded:** not reachable (no consent, suppressed, no valid address for the channel), merged person_ids, anyone who booked again before day 21.
- **Control:** 20 % held out (person_id number divisible by 5: deterministic, nobody changes group), 80 % activated.
- **Message:** "How did {dog_name} enjoy daycare?" in the consented channel, sent from Segments & Activation > Send to activated people. Only people still inside the 30-day window and without a second booking get it, and nobody gets it twice. Control people are recorded as `held_out`.
- **Success:** second-booking rate within 30 days of entry, activated vs control. The difference is the lift.

On the synthetic data (reference date 12 Dec 2026): 4 entered (3 activated, 1 control), 1 waiting, 2 excluded (Hugo booked again, Laura no consent). Activated 2/2 converted, control 0/1. With so few people this only proves the mechanics; a real test needs a few hundred entrants per group before reading the difference.

### Coverage check
The four presets never overlap: Champions need both lines, Loyals exactly one, At Risk a single visit, New Leads no visit at all. On the synthetic data every reachable repeat customer is in a segment except Sofía Marín (one grooming + one daycare visit): she has tried both lines but only once each, so she is neither loyal to one line nor a Champion yet. She is covered by the day-21 journey instead.
