-- =====================================================================
-- Phase 15 migration: run ONCE in Supabase > SQL Editor. Keeps your data.
-- Adds last_lead_at, lead_recency_days and lead_interest to the person view
-- and the fourth segment, New Leads.
-- =====================================================================
drop view if exists dq_summary, person cascade;

create view person with (security_invoker = true) as
with ref as (select reference_date from crm_settings where id = 1),
agg as (
  select p.person_id,
    count(i.*) filter (where i.status = 'completed' and i.type = 'grooming')                  as grooming_count,
    count(i.*) filter (where i.status = 'completed' and i.type in ('daycare', 'hotel'))        as daycare_hotel_count,
    count(i.*) filter (where i.status = 'completed' and i.type <> 'lead')                     as total_visits,
    coalesce(sum(i.amount_eur) filter (where i.status = 'completed' and i.type <> 'lead'), 0) as total_spend_eur,
    max(coalesce(i.ended_at, i.occurred_at)) filter (where i.status = 'completed' and i.type <> 'lead') as last_visit_at,
    min(i.occurred_at) filter (where i.status = 'completed' and i.type <> 'lead')            as first_visit_at,
    bool_or(i.status = 'scheduled' and i.occurred_at::date > (select reference_date from ref)) as has_future_booking,
    count(distinct i.source_name)                                                              as source_count,
    max(i.occurred_at) filter (where i.type = 'lead')                                          as last_lead_at
  from person_core p
  left join interaction i on i.person_id = p.person_id
  group by p.person_id
)
select
  p.person_id,
  p.merged_into_person_id,
  p.full_name,
  p.name_norm,
  p.email_norm,
  p.phone_norm,
  p.postal_code,
  pa.district_or_city,
  case
    when a.total_visits = 0 then 'prospect'
    when ((select reference_date from ref) - a.last_visit_at::date) > 365 then 'lapsed'
    when a.total_visits = 1 then 'first_time'
    else 'repeat'
  end as lifecycle_stage,
  coalesce(c.consent_marketing, false)  as consent_marketing,
  coalesce(c.consent_channel, 'none')   as consent_channel,
  c.consent_updated_at,
  (s.person_id is not null)             as suppressed_flag,
  s.reason                              as suppression_reason,
  (coalesce(c.consent_marketing, false)
    and s.person_id is null
    and p.merged_into_person_id is null
    and case coalesce(c.consent_channel, 'none')
          when 'email'        then p.email_norm is not null
          when 'whatsapp_sms' then p.phone_norm is not null
          when 'social_ads'   then p.email_norm is not null or p.phone_norm is not null
          else false
        end)                            as is_reachable,
  a.grooming_count,
  a.daycare_hotel_count,
  a.total_visits,
  a.total_spend_eur,
  ((select reference_date from ref) - a.last_visit_at::date) as recency_days,
  coalesce(a.has_future_booking, false) as has_future_booking,
  -- extra context (not in the brief's list, used by the screens)
  a.last_visit_at,
  a.first_visit_at,
  a.source_count,
  (select count(*) from dog d where d.person_id = p.person_id and d.merged_into_dog_id is null) as dogs_count,
  (select count(*) from person_source_link l where l.person_id = p.person_id and l.review_status = 'needs_review') as open_reviews,
  p.created_at,
  -- leads (web form): when the last one arrived and what it asked for (New Leads segment)
  a.last_lead_at,
  ((select reference_date from ref) - a.last_lead_at::date) as lead_recency_days,
  (select lower(substring(i2.detail from 'Interested in (.*)')) from interaction i2
    where i2.person_id = p.person_id and i2.type = 'lead' order by i2.occurred_at desc limit 1) as lead_interest
from person_core p
join agg a on a.person_id = p.person_id
left join postal_area pa on pa.postal_code = p.postal_code
left join person_consent c on c.person_id = p.person_id
left join person_suppression s on s.person_id = p.person_id;

create view dq_summary with (security_invoker = true) as
with p as (select * from person where merged_into_person_id is null),
src as (select (select count(*) from source_grooming) + (select count(*) from source_daycare_hotel)
             + (select count(*) from source_web_lead) as n)
select
  (select count(*) from p)                                                   as active_persons,
  (select n from src)                                                        as raw_rows,
  (select count(*) from p where email_norm is not null)                      as with_usable_email,
  (select count(*) from p where consent_marketing)                           as with_consent,
  (select count(*) from p where is_reachable)                                as reachable,
  (select count(*) from person_source_link) - (select count(*) from p)       as rows_collapsed,
  (select count(*) from person_core where merged_into_person_id is not null) as persons_merged,
  (select n from src) - (select count(*) from person_source_link)            as unlinked_rows,
  (select count(*) from person_source_link where review_status = 'needs_review') as rows_in_review,
  (select count(*) from p where last_visit_at is null or recency_days > 730) as stale_24m,
  (select count(*) from p where not is_reachable)                            as not_reachable,
  (select reference_date from crm_settings where id = 1)                     as reference_date;

grant select on person, dq_summary to anon, authenticated, service_role;

insert into segment (name, description, action, criteria, is_preset)
select 'New Leads', 'Filled in the website form in the last 30 days and have not come in yet.',
 'Welcome email with a first-visit offer for the service they asked about. Success = share who complete a first visit within 30 days.',
 '{"lifecycleStages":["prospect"],"leadRecencyDaysLte":30,"hasFutureBooking":false,"noOpenReview":true}', true
where not exists (select 1 from segment where name = 'New Leads');
