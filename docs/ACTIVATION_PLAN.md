# Activation plan

## Segments (rules, counted live; is_reachable is always required)

| Segment | Rule | Why | Action | Channel |
|---|---|---|---|---|
| Champions | grooming_count > 3 AND daycare_hotel_count ≥ 1 AND recency_days ≤ 180 | Use two services and came recently: the most valuable families | Priority booking / early access to Christmas and summer hotel dates. **No discount** (they already pay full price) | Their consented channel |
| Loyals | grooming_count > 2 AND daycare_hotel_count = 0 AND recency_days ≤ 180 | Trust us with grooming but never tried daycare or hotel | Service expansion: a first daycare day or hotel night offer | Their consented channel |
| At Risk | total_visits = 1 AND recency_days > 270 AND has_future_booking = false | One visit, then nothing for 9 months | Reactivation message after the one-off visit | Their consented channel |

On the synthetic data: Champions 2 reachable of 3 (Carmen has no consent), Loyals 2 of 3 (Sergio unsubscribed), At Risk 2 of 2.

## Journey trigger: post first stay or daycare with no second booking (day 21)

- **Event:** a daycare or hotel interaction becomes `completed` and it is the person's first one.
- **Entry (day 21 after check-out):** is_reachable, exactly 1 completed daycare/hotel stay, no second booking made, has_future_booking = false.
- **Excluded:** not reachable (no consent, suppressed, no valid address for the channel), merged person_ids, anyone who booked again before day 21.
- **Control:** 20 % held out (person_id number divisible by 5: deterministic, nobody changes group), 80 % activated.
- **Message:** "How did {dog_name} enjoy the stay?" in the consented channel, sent from Segments & Activation > Send to activated people. Only people still inside the 30-day window and without a second booking get it, and nobody gets it twice. Control people are recorded as `held_out`.
- **Success:** second-booking rate within 30 days of entry, activated vs control. The difference is the lift.

On the synthetic data (reference date 12 Dec 2026): 4 entered (3 activated, 1 control), 1 waiting, 2 excluded (Hugo booked again, Laura no consent). Activated 2/2 converted, control 0/1. With so few people this only proves the mechanics; a real test needs a few hundred entrants per group before reading the difference.
