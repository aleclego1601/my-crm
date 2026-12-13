-- =====================================================================
-- Barkwell CRM v2: two business lines, dog grooming and dog daycare
-- Supabase / PostgreSQL schema. Run the whole file in SQL Editor > Run.
-- Re-running it DROPS EVERYTHING and recreates it; reload with `npm run ingest`.
--
--   Raw sources (untouched)  -> person_source_link (the decision) -> person_core (the human)
--   person_core 1:N dog, 1:N interaction, 1:N consent_event
--   The `person` VIEW exposes every person field, including the derived
--   attributes, computed live from the data: nothing derived is typed by hand.
-- =====================================================================

-- leftovers of the first version (dog shelter / vet / shop): removed for good
drop view if exists audience_email, audience_sms, contact_consent, contact_dog, contact_profile, identity_pass_summary, shelter_dog_view cascade;
do $$ declare f record; begin
  for f in select oid::regprocedure as sig from pg_proc where proname in ('merge_contacts', 'unmerge_contact') and pronamespace = 'public'::regnamespace loop
    execute 'drop function ' || f.sig || ' cascade';
  end loop;
end $$;
drop table if exists review_queue, contact_identifier, consent_record, contact_source_link, shelter_dog,
  source_adoptions, source_bookings, source_shop, source_vet cascade;
drop table if exists contact cascade;
drop view if exists dq_summary, identity_summary, person, person_consent, person_suppression cascade;
drop function if exists merge_persons(text, text, text) cascade;
drop function if exists move_source_row(text, text, text, text, text, text) cascade;
drop function if exists unmerge_person(text) cascade;
drop table if exists campaign_message, campaign, segment, merge_log, suppression, consent_event, interaction, person_source_link, dog,
  person_core, postal_area, crm_settings, source_grooming, source_daycare, source_daycare_hotel, source_web_lead cascade;
drop sequence if exists person_seq, dog_seq, interaction_seq, link_seq;

-- ---------------------------------------------------------------------
-- Settings: the reference date every derived attribute is computed against.
-- ---------------------------------------------------------------------
create table crm_settings (
  id             int primary key default 1 check (id = 1),
  reference_date date not null
);
insert into crm_settings (reference_date) values (date '2026-12-12');

create table postal_area (
  postal_code      text primary key,
  district_or_city text not null
);
insert into postal_area values
  ('28001','Salamanca'),('28006','Salamanca'),('28009','Retiro'),('28007','Retiro'),
  ('28010','Chamberí'),('28015','Chamberí'),('28003','Chamberí'),('28020','Tetuán'),
  ('28039','Tetuán'),('28016','Chamartín'),('28036','Chamartín'),('28043','Hortaleza'),
  ('28033','Hortaleza'),('28108','Alcobendas'),('28100','Alcobendas'),('28223','Pozuelo de Alarcón');

-- ---------------------------------------------------------------------
-- 1. RAW SOURCES: text, exactly as they arrived. Never cleaned in place.
-- ---------------------------------------------------------------------
create table source_grooming (            -- grooming booking system
  raw_grooming_id   text primary key,
  client_name       text,
  phone             text,
  email             text,
  dog_name          text,
  breed             text,
  service_detail    text,
  requested_at      text,
  appointment_at    text,
  amount_eur        text,
  channel           text,
  booking_status    text,     -- completed / scheduled / cancelled / no_show
  postal_code       text,
  marketing_consent text,     -- asked at reception: yes / no / blank
  consent_channel   text,
  loaded_at         timestamptz default now()
);

create table source_daycare (            -- daycare days, booked by WhatsApp or at reception: NO email column (phone only)
  raw_daycare_id       text primary key,
  owner_name        text,
  phone             text,
  dog_name          text,
  breed             text,
  requested_at      text,
  check_in_at       text,     -- drop-off
  check_out_at      text,     -- pick-up (same day)
  amount_eur        text,
  channel           text,
  booking_status    text,
  postal_code       text,
  marketing_consent text,
  consent_channel   text,
  loaded_at         timestamptz default now()
);

create table source_web_lead (            -- website contact form
  raw_lead_id       text primary key,
  contact_name      text,
  phone             text,
  email             text,
  dog_name          text,
  interest_service  text,
  postal_code       text,
  submitted_at      text,
  consent_given     text,
  consent_channel   text,
  loaded_at         timestamptz default now()
);

-- ---------------------------------------------------------------------
-- 2. THE PERSON. person_id is minted by the CRM (P-001), never changes,
--    and is never an email, phone, dog name or external id.
-- ---------------------------------------------------------------------
create sequence person_seq;
create sequence dog_seq;
create sequence interaction_seq;
create sequence link_seq;

create table person_core (
  person_id             text primary key default 'P-' || lpad(nextval('person_seq')::text, 3, '0'),
  merged_into_person_id text references person_core(person_id),
  full_name             text,
  name_norm             text,
  email_norm            text,
  phone_norm            text,
  postal_code           text,
  created_at            timestamptz not null default now(),
  merged_at             timestamptz
);
create index on person_core (email_norm);
create index on person_core (phone_norm);

create table dog (
  dog_id             text primary key default 'D-' || lpad(nextval('dog_seq')::text, 3, '0'),
  person_id          text not null references person_core(person_id),
  dog_name           text not null,
  dog_name_norm      text not null,
  breed              text,
  size_or_age        text,
  care_notes         text,
  grooming_notes     text,
  vaccine_status     text,
  merged_into_dog_id text references dog(dog_id),
  original_person_id text not null references person_core(person_id),   -- owner when first seen (used to undo a merge)
  created_at         timestamptz not null default now()
);
create index on dog (person_id);

-- The bridge: which raw row resolved to which person, by which rule, with which review status.
create table person_source_link (
  link_id             text primary key default 'L-' || lpad(nextval('link_seq')::text, 4, '0'),
  person_id           text not null references person_core(person_id),
  source_name         text not null check (source_name in ('source_grooming', 'source_daycare', 'source_web_lead')),
  source_row_id       text not null,
  match_method        text not null check (match_method in ('exact_email', 'exact_phone', 'probable_name_dog', 'cross_check_review', 'new_person', 'exact_duplicate')),
  review_status       text not null check (review_status in ('auto_linked', 'needs_review', 'confirmed_match', 'separated_cross_data')),
  candidate_person_id text references person_core(person_id),   -- who the row might be (step 2)
  original_person_id  text not null references person_core(person_id),
  review_note         text,
  resolved_at         timestamptz not null default now(),
  decided_at          timestamptz,
  unique (source_name, source_row_id)
);
create index on person_source_link (person_id);

-- ---------------------------------------------------------------------
-- 3. THINGS THAT HAPPEN
-- ---------------------------------------------------------------------
create table interaction (
  interaction_id  text primary key default 'I-' || lpad(nextval('interaction_seq')::text, 4, '0'),
  person_id       text not null references person_core(person_id),
  original_person_id text not null references person_core(person_id),  -- owner before any merge (used to undo it)
  dog_id          text references dog(dog_id),
  type            text not null check (type in ('lead', 'grooming', 'daycare')),
  booked_at       timestamptz,
  occurred_at     timestamptz not null,
  ended_at        timestamptz,
  duration_units  numeric,
  status          text not null check (status in ('completed', 'scheduled', 'cancelled', 'no_show')),
  amount_eur      numeric,
  channel         text check (channel in ('web_form', 'reception_tpv', 'phone_whatsapp')),
  detail          text,
  source_name     text not null,   -- source table, or 'manual' when added in the app
  source_row_id   text not null,
  unique (source_name, source_row_id)
);
create index on interaction (person_id, occurred_at desc);

-- Every consent answer we received, with when and where. Current consent = the latest.
create table consent_event (
  consent_event_id  bigserial primary key,
  person_id         text not null references person_core(person_id),
  original_person_id text not null references person_core(person_id),
  consent_marketing boolean not null,
  consent_channel   text not null check (consent_channel in ('email', 'whatsapp_sms', 'social_ads', 'none')),
  captured_at       timestamptz not null,
  source_name       text not null,
  source_row_id     text
);
create index on consent_event (person_id, captured_at desc);

-- Suppression list (unsubscribes, bounces, complaints). Matched by person, email or phone.
create table suppression (
  suppression_id  bigserial primary key,
  person_id       text references person_core(person_id),
  original_person_id text references person_core(person_id),
  email_norm      text,
  phone_norm      text,
  reason          text not null,
  suppressed_at   timestamptz not null,
  lifted_at       timestamptz
);

create table merge_log (
  merge_id     bigserial primary key,
  survivor_id  text not null references person_core(person_id),
  merged_id    text not null references person_core(person_id),
  reason       text not null,
  survivor_before jsonb not null,        -- survivor's golden record before the merge (restored on undo)
  merged_at    timestamptz not null default now(),
  undone_at    timestamptz
);

-- A segment is a RULE stored as JSON, never a list of people.
create table segment (
  segment_id   bigserial primary key,
  name         text not null,
  description  text,
  action       text,
  criteria     jsonb not null,
  is_preset    boolean not null default false,
  created_at   timestamptz not null default now()
);
insert into segment (name, description, action, criteria, is_preset) values
('New Leads', 'Wrote to us on the web in the last 30 days and have not come in yet.',
 'Welcome email with a first-visit offer for the service they asked about. Success = share who complete a first visit within 30 days.',
 '{"stage":"new_lead","leadRecencyDaysLte":30,"hasFutureBooking":false,"noOpenReview":true}', true),
('Loyals', 'Repeat customers outside the top 10 %. The cross-sell goes to those who use ONE line only (2+ grooming and never daycare, or 2+ daycare and never grooming).',
 'Cross-sell the other line: groomers get a first daycare day; daycare customers get a first grooming session.',
 '{"stage":"loyal","oneServiceVisitsGte":2}', true),
('Champions', 'Top 10 % of active customers by value (total spend), whatever line they use.',
 'Priority booking for the busiest daycare weeks and the pre-holiday grooms (Christmas, summer). No discount.',
 '{"stage":"champion"}', true),
('At Risk', 'Have visited, but not for more than 270 days (about 9 months), and nothing booked.',
 'One reactivation message, no discount. Defined stop: whoever does not come back within 60 days of it is added to the suppression list.',
 '{"stage":"at_risk","hasFutureBooking":false}', true);

-- ---------------------------------------------------------------------
-- CAMPAIGNS: every message sent from the CRM, per person. Control-group
-- people of the journey are recorded as held_out (they get nothing).
-- ---------------------------------------------------------------------
create table campaign (
  campaign_id  bigserial primary key,
  name         text not null,
  kind         text not null check (kind in ('segment', 'journey')),
  segment_id   bigint references segment(segment_id) on delete set null,
  subject      text not null,
  body         text not null,
  delivery     text not null check (delivery in ('demo_log', 'resend_test_inbox')),
  created_at   timestamptz not null default now()
);

create table campaign_message (
  message_id         bigserial primary key,
  campaign_id        bigint not null references campaign(campaign_id) on delete cascade,
  person_id          text not null references person_core(person_id),
  original_person_id text not null references person_core(person_id),
  channel            text not null check (channel in ('email', 'whatsapp_sms', 'social_ads')),
  to_address         text,
  status             text not null check (status in ('sent', 'logged', 'failed', 'held_out')),
  error              text,
  sent_at            timestamptz not null default now(),
  unique (campaign_id, person_id)
);
create index on campaign_message (person_id);

-- =====================================================================
-- MERGE: one person_id survives; the other stays, pointing at it.
-- =====================================================================
create function merge_persons(p_survivor text, p_loser text, p_reason text)
returns void language plpgsql as $$
declare d record; v_target text;
begin
  if p_survivor = p_loser then raise exception 'cannot merge a person into itself'; end if;
  if exists (select 1 from person_core where person_id in (p_survivor, p_loser) and merged_into_person_id is not null) then
    raise exception 'both persons must be active';
  end if;
  -- dogs: a dog with the same normalised name becomes one dog
  for d in select * from dog where person_id = p_loser and merged_into_dog_id is null loop
    select dog_id into v_target from dog
      where person_id = p_survivor and dog_name_norm = d.dog_name_norm and merged_into_dog_id is null limit 1;
    if v_target is null then
      update dog set person_id = p_survivor where dog_id = d.dog_id;
    else
      update interaction set dog_id = v_target where dog_id = d.dog_id;
      update dog set merged_into_dog_id = v_target where dog_id = d.dog_id;
      update dog s set breed = coalesce(s.breed, d.breed), size_or_age = coalesce(s.size_or_age, d.size_or_age),
        care_notes = coalesce(s.care_notes, d.care_notes), grooming_notes = coalesce(s.grooming_notes, d.grooming_notes),
        vaccine_status = coalesce(s.vaccine_status, d.vaccine_status)
      where s.dog_id = v_target;
    end if;
  end loop;
  update interaction         set person_id = p_survivor where person_id = p_loser;
  update person_source_link  set person_id = p_survivor where person_id = p_loser;
  update consent_event       set person_id = p_survivor where person_id = p_loser;
  update suppression         set person_id = p_survivor where person_id = p_loser;
  update campaign_message    set person_id = p_survivor where person_id = p_loser;
  update person_source_link  set candidate_person_id = p_survivor where candidate_person_id = p_loser;
  insert into merge_log (survivor_id, merged_id, reason, survivor_before)
    select p_survivor, p_loser, p_reason, to_jsonb(s) from person_core s where s.person_id = p_survivor;
  update person_core s set
    full_name   = coalesce(s.full_name, l.full_name),
    name_norm   = coalesce(s.name_norm, l.name_norm),
    email_norm  = coalesce(s.email_norm, l.email_norm),
    phone_norm  = coalesce(s.phone_norm, l.phone_norm),
    postal_code = coalesce(s.postal_code, l.postal_code)
  from person_core l where s.person_id = p_survivor and l.person_id = p_loser;
  update person_core set merged_into_person_id = p_survivor, merged_at = now() where person_id = p_loser;
end $$;

-- UNDO a merge: everything that originally belonged to the merged person goes back to it.
-- Possible because links keep original_person_id and dogs keep original_person_id.
create function unmerge_person(p_loser text)
returns void language plpgsql as $$
declare v_survivor text; v_log merge_log%rowtype;
begin
  select merged_into_person_id into v_survivor from person_core where person_id = p_loser;
  if v_survivor is null then raise exception '% is not merged', p_loser; end if;
  select * into v_log from merge_log where merged_id = p_loser and survivor_id = v_survivor and undone_at is null
    order by merged_at desc limit 1;
  if v_log.merge_id is null then raise exception 'no merge log for %', p_loser; end if;
  if exists (select 1 from person_core where merged_into_person_id = v_survivor and merged_at > v_log.merged_at) then
    raise exception 'undo the later merges into % first', v_survivor;
  end if;
  -- dogs that were the loser's come back (and stop pointing at the survivor's dog)
  update dog set person_id = p_loser, merged_into_dog_id = null
    where original_person_id = p_loser and (person_id = v_survivor or merged_into_dog_id is not null);
  update person_source_link set person_id = p_loser  where original_person_id = p_loser and person_id = v_survivor;
  update interaction        set person_id = p_loser  where original_person_id = p_loser and person_id = v_survivor;
  update consent_event      set person_id = p_loser  where original_person_id = p_loser and person_id = v_survivor;
  update suppression        set person_id = p_loser  where original_person_id = p_loser and person_id = v_survivor;
  update campaign_message   set person_id = p_loser  where original_person_id = p_loser and person_id = v_survivor;
  -- point the loser's interactions at the loser's own dogs again (same dog name)
  update interaction i set dog_id = d2.dog_id
    from dog d1, dog d2
    where i.person_id = p_loser and d1.dog_id = i.dog_id and d1.person_id <> p_loser
      and d2.person_id = p_loser and d2.dog_name_norm = d1.dog_name_norm and d2.merged_into_dog_id is null;
  update person_source_link set candidate_person_id = p_loser
    where person_id = p_loser and candidate_person_id = v_survivor and match_method = 'probable_name_dog';
  update person_core s set
    full_name = b.full_name, name_norm = b.name_norm, email_norm = b.email_norm,
    phone_norm = b.phone_norm, postal_code = b.postal_code
  from jsonb_populate_record(null::person_core, v_log.survivor_before) b
  where s.person_id = v_survivor;
  update person_core set merged_into_person_id = null, merged_at = null where person_id = p_loser;
  update merge_log set undone_at = now() where merge_id = v_log.merge_id;
end $$;

-- Move ONE raw row (its link, interaction and consent) to another person: used to
-- separate crossed data (a partner using the same phone) or to undo a link.
create function move_source_row(p_source text, p_row text, p_person text, p_dog_name text, p_dog_name_norm text, p_breed text)
returns void language plpgsql as $$
declare v_dog text; v_old_dog text;
begin
  select dog_id into v_old_dog from interaction where source_name = p_source and source_row_id = p_row;
  if p_dog_name_norm is not null then
    select dog_id into v_dog from dog where person_id = p_person and dog_name_norm = p_dog_name_norm and merged_into_dog_id is null limit 1;
    if v_dog is null then
      -- the new dog keeps the notes written on the provisional record (same dog, other owner)
      insert into dog (person_id, original_person_id, dog_name, dog_name_norm, breed, size_or_age, care_notes, grooming_notes, vaccine_status)
      select p_person, p_person, p_dog_name, p_dog_name_norm, coalesce(p_breed, o.breed), o.size_or_age, o.care_notes, o.grooming_notes, o.vaccine_status
      from (select 1) x left join dog o on o.dog_id = v_old_dog and o.dog_name_norm = p_dog_name_norm
      returning dog_id into v_dog;
    end if;
  end if;
  update person_source_link set person_id = p_person, original_person_id = p_person where source_name = p_source and source_row_id = p_row;
  update interaction set person_id = p_person, original_person_id = p_person, dog_id = v_dog where source_name = p_source and source_row_id = p_row;
  update consent_event set person_id = p_person, original_person_id = p_person where source_name = p_source and source_row_id = p_row;
  -- a dog record that only existed because of this row now lives with its real owner
  if v_old_dog is not null and v_dog is not null and v_old_dog <> v_dog
     and not exists (select 1 from interaction where dog_id = v_old_dog) then
    update dog set merged_into_dog_id = v_dog where dog_id = v_old_dog;
  end if;
end $$;

-- =====================================================================
-- DERIVED (views). Everything below is computed from the tables above.
-- =====================================================================
create view person_consent with (security_invoker = true) as
select distinct on (person_id) person_id, consent_marketing, consent_channel, captured_at as consent_updated_at, source_name
from consent_event
order by person_id, captured_at desc, consent_event_id desc;

create view person_suppression with (security_invoker = true) as
select distinct on (p.person_id) p.person_id, s.reason, s.suppressed_at
from person_core p
join suppression s on s.lifted_at is null and (
     s.person_id = p.person_id
  or (s.email_norm is not null and s.email_norm = p.email_norm)
  or (s.phone_norm is not null and s.phone_norm = p.phone_norm))
order by p.person_id, s.suppressed_at desc;

create view person with (security_invoker = true) as
with ref as (select reference_date from crm_settings where id = 1),
agg as (
  select p.person_id,
    count(i.*) filter (where i.status = 'completed' and i.type = 'grooming')                  as grooming_count,
    count(i.*) filter (where i.status = 'completed' and i.type = 'daycare')        as daycare_count,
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
  a.daycare_count,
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
    where i2.person_id = p.person_id and i2.type = 'lead' order by i2.occurred_at desc limit 1) as lead_interest,
  -- value decile among ACTIVE customers (visited, not merged, seen in the last 270 days): 1 = top 10 % by spend (Champions)
  case when p.merged_into_person_id is null and a.total_visits > 0
            and ((select reference_date from ref) - a.last_visit_at::date) <= 270
       then ntile(10) over (
              partition by (p.merged_into_person_id is null and a.total_visits > 0
                            and ((select reference_date from ref) - a.last_visit_at::date) <= 270)
              order by a.total_spend_eur desc, p.person_id)
  end as value_decile
from person_core p
join agg a on a.person_id = p.person_id
left join postal_area pa on pa.postal_code = p.postal_code
left join person_consent c on c.person_id = p.person_id
left join person_suppression s on s.person_id = p.person_id;

create view identity_summary with (security_invoker = true) as
select match_method, review_status, count(*) as source_rows
from person_source_link group by match_method, review_status order by match_method, review_status;

-- The six data quality numbers (technical guide, phase 9), each with its denominator.
create view dq_summary with (security_invoker = true) as
with p as (select * from person where merged_into_person_id is null),
src as (select (select count(*) from source_grooming) + (select count(*) from source_daycare)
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

-- =====================================================================
-- ACCESS: public read-only (synthetic data); writes only through the
-- server with the secret key. Explicit grants (Supabase no longer
-- exposes new tables automatically).
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['crm_settings','postal_area','source_grooming','source_daycare','source_web_lead',
    'person_core','dog','person_source_link','interaction','consent_event','suppression','merge_log','segment','campaign','campaign_message']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "public read" on %I for select to anon, authenticated using (true)', t);
    execute format('grant select on %I to anon, authenticated', t);
    execute format('grant select, insert, update, delete on %I to service_role', t);
  end loop;
end $$;
grant select on person, person_consent, person_suppression, identity_summary, dq_summary to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to service_role;
revoke execute on function merge_persons(text, text, text) from public, anon, authenticated;
revoke execute on function move_source_row(text, text, text, text, text, text) from public, anon, authenticated;
revoke execute on function unmerge_person(text) from public, anon, authenticated;
grant execute on function unmerge_person(text) to service_role;
grant execute on function merge_persons(text, text, text) to service_role;
grant execute on function move_source_row(text, text, text, text, text, text) to service_role;
