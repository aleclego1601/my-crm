-- Phase 16: Loyals = repeat customers of ONE service line (grooming only OR daycare/hotel only).
-- Optional: only needed if you keep your current data. The recommended path re-runs schema.sql.
update segment
set description = 'Repeat customers of ONE service line, seen in the last 6 months: 2+ grooming visits and never daycare or the hotel, or 2+ daycare/hotel visits and never grooming.',
    action      = 'Cross-sell the other line: groomers get a first daycare day or hotel night; daycare and hotel customers get a first grooming session.',
    criteria    = '{"oneServiceVisitsGte":2,"recencyDaysLte":180}'
where name = 'Loyals' and is_preset;
