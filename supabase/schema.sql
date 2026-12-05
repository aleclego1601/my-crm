-- =====================================================================
-- Barkwell Canine Care CRM: database schema (Supabase / PostgreSQL)
--
-- Run this whole file once in Supabase > SQL Editor > New query > Run.
-- It is safe to re-run: it drops and recreates everything (ALL DATA IS LOST,
-- then you re-load it with `npm run ingest`).
--
-- Three kinds of table, as in the brief:
--   1. The raw sources, untouched, exactly as they arrived   (source_*)
--   2. The person, one row per human, with an id WE mint      (contact)
--      + the link table that records which source row became which person
--        and by which rule                                    (contact_source_link)
--   3. The things that happen, many per person                (interaction, consent_record)
-- Business layer on top: shelter_dog, segment, review_queue, merge_log.
-- Derived attributes are VIEWS: computed from the data, never typed in.
-- =====================================================================

drop view if exists dq_summary, identity_pass_summary, audience_sms, audience_email,
  contact_profile, contact_dog, contact_consent, shelter_dog_view cascade;
drop function if exists merge_contacts(bigint, bigint, int, text, boolean) cascade;
drop function if exists unmerge_contact(bigint) cascade;
drop table if exists segment, review_queue, merge_log, consent_record, interaction,
  contact_identifier, contact_source_link, contact, shelter_dog,
  source_bookings, source_vet, source_shop, source_adoptions cascade;

-- ---------------------------------------------------------------------
-- 1. RAW SOURCES: text columns, stored exactly as they arrived.
--    We never clean data in place. Cleaning happens on the way into the
--    golden record (lib/normalize.ts), so we can always show what arrived.
-- ---------------------------------------------------------------------
create table source_bookings (            -- online booking platform: boarding, grooming, daycare
  booking_id             text primary key,
  owner_name             text,
  email                  text,
  phone                  text,
  city                   text,
  dog_name               text,
  dog_breed              text,
  service                text,
  booked_at              text,             -- yyyy-mm-dd
  nights                 text,
  price_eur              text,
  marketing_email_opt_in text,             -- yes / no / blank
  sms_opt_in             text,
  loaded_at              timestamptz default now()
);

create table source_vet (                 -- veterinary clinic software: NO email column
  visit_id               text primary key,
  owner_full_name        text,
  mobile                 text,
  city                   text,
  dog_name               text,
  microchip              text,
  treatment              text,
  visit_date             text,             -- dd/mm/yyyy
  amount_eur             text,             -- decimal comma: "45,00"
  next_due_date          text,             -- dd/mm/yyyy, vaccinations only
  sms_reminders_opt_in   text,
  loaded_at              timestamptz default now()
);

create table source_shop (                -- shop till: email only, no name, no phone
  ticket_id              text primary key,
  customer_email         text,
  sold_at                text,             -- yyyy-mm-dd HH:MM
  product                text,
  category               text,
  amount_eur             text,
  loaded_at              timestamptz default now()
);

create table source_adoptions (           -- shelter adoption web form
  application_id         text primary key,
  applicant_name         text,
  email                  text,
  phone                  text,
  city                   text,
  shelter_dog_id         text,
  submitted_on           text,             -- dd/mm/yyyy
  status                 text,             -- submitted / in_review / adopted / rejected / withdrawn
  newsletter_opt_in      text,
  opt_in_confirmed       text,             -- double opt-in confirmation click
  loaded_at              timestamptz default now()
);

-- ---------------------------------------------------------------------
-- 2. THE PERSON (golden record). contact_id is minted here, belongs to no
--    source system and never changes. Email and phone are ATTRIBUTES used to
--    find somebody, never the key.
-- ---------------------------------------------------------------------
create table contact (
  contact_id      bigserial primary key,
  first_name      text,
  last_name       text,
  email_norm      text unique,             -- primary normalised email (others live in contact_identifier)
  phone_norm      text,                    -- primary normalised phone
  city            text,
  merged_into     bigint references contact(contact_id),  -- dead ids point at the survivor
  merged_at       timestamptz,
  created_at      timestamptz not null default now()
);
create index on contact (merged_into);

-- Every email / phone / name+city we have seen for a person, one row per source row.
-- This is how pass 1 finds a person by their SECOND email.
create table contact_identifier (
  identifier_id   bigserial primary key,
  contact_id      bigint not null references contact(contact_id),
  kind            text not null check (kind in ('email', 'phone', 'name_city')),
  value_norm      text not null,
  source_name     text not null,
  source_row_id   text not null,
  unique (source_name, source_row_id, kind)
);
create index on contact_identifier (kind, value_norm);
create index on contact_identifier (contact_id);

-- The link table: one source row resolved into one person, and WHY.
create table contact_source_link (
  link_id             bigserial primary key,
  contact_id          bigint not null references contact(contact_id),  -- current owner (moves on merge)
  original_contact_id bigint not null references contact(contact_id),  -- owner at resolution time (makes merges reversible)
  source_name         text not null check (source_name in ('bookings', 'vet', 'shop', 'adoptions')),
  source_row_id       text not null,
  match_pass          int  not null check (match_pass between 1 and 5),
  match_method        text not null,   -- email_exact | new_contact_email | phone_exact | phone_after_merge | new_contact_review | new_contact
  match_score         numeric not null,
  flagged             boolean not null default false,
  duplicate_of_row_id text,            -- exact duplicate of another row of the same source
  resolved_at         timestamptz not null default now(),
  unique (source_name, source_row_id)  -- one source row resolves to at most one contact (idempotency)
);
create index on contact_source_link (contact_id);

-- ---------------------------------------------------------------------
-- 3. THINGS THAT HAPPEN
-- ---------------------------------------------------------------------
create table interaction (
  interaction_id  bigserial primary key,
  contact_id      bigint not null references contact(contact_id),
  occurred_at     timestamptz not null,
  type            text not null,     -- boarding | grooming | daycare | vet_visit | shop_purchase | adoption_application
  service_line    text not null check (service_line in ('care', 'vet', 'retail', 'shelter')),
  amount_eur      numeric,
  channel         text,              -- online_booking | clinic | in_store | web_form
  detail          text,              -- treatment, product, adoption status...
  dog_name        text,
  dog_breed       text,
  microchip       text,
  next_due_at     date,              -- vet: next vaccination due
  source_name     text not null,
  source_row_id   text not null,
  unique (source_name, source_row_id)
);
create index on interaction (contact_id, occurred_at desc);

-- Consent is an event too: every opt-in / opt-out we received, per channel.
-- The CURRENT consent is the most recent record per contact and channel.
create table consent_record (
  consent_id      bigserial primary key,
  contact_id      bigint not null references contact(contact_id),
  channel         text not null check (channel in ('email', 'sms')),
  status          text not null check (status in ('granted', 'denied')),
  captured_at     timestamptz not null,
  confirmed_at    timestamptz,       -- double opt-in confirmation (null = never confirmed)
  source_name     text not null,
  source_row_id   text not null,
  unique (source_name, source_row_id, channel)
);
create index on consent_record (contact_id, channel, captured_at desc);

-- ---------------------------------------------------------------------
-- IDENTITY GOVERNANCE
-- ---------------------------------------------------------------------
create table merge_log (
  merge_id      bigserial primary key,
  survivor_id   bigint not null references contact(contact_id),
  merged_id     bigint not null references contact(contact_id),
  match_pass    int,
  reason        text not null,
  flagged       boolean not null default false,
  moved_email   text,                -- primary email moved from the loser to the survivor, if any
  merged_at     timestamptz not null default now(),
  undone_at     timestamptz
);

create table review_queue (                 -- pass 4: suggestions, NEVER automatic merges
  review_id            bigserial primary key,
  source_name          text not null,
  source_row_id        text not null,
  contact_id           bigint not null references contact(contact_id),  -- the contact the row became
  candidate_contact_id bigint not null references contact(contact_id),  -- who it might be
  reason               text not null,
  score                numeric not null,
  status               text not null default 'pending' check (status in ('pending', 'merged', 'rejected')),
  created_at           timestamptz not null default now(),
  decided_at           timestamptz,
  unique (source_name, source_row_id, candidate_contact_id)
);

-- ---------------------------------------------------------------------
-- BUSINESS LAYER
-- ---------------------------------------------------------------------
create table shelter_dog (
  shelter_dog_id  text primary key,
  name            text not null,
  breed           text,
  size            text,
  sex             text,
  age_years       int,
  intake_date     date,
  status          text not null check (status in ('available', 'reserved', 'adopted'))
);

-- A segment is a RULE, not a list: we store the criteria (JSON), never the rows.
create table segment (
  segment_id      bigserial primary key,
  name            text not null,
  description     text,
  channel         text not null check (channel in ('email', 'sms')),
  criteria        jsonb not null default '{}'::jsonb,
  activation_play text,
  is_preset       boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- =====================================================================
-- MERGE / UNMERGE. One id survives, the other stays in the table pointing
-- at the survivor (merged_into), so anything that references it still resolves.
-- =====================================================================
create function merge_contacts(p_survivor bigint, p_loser bigint, p_pass int, p_reason text, p_flagged boolean)
returns void language plpgsql as $$
declare v_email text;
begin
  if p_survivor = p_loser then raise exception 'cannot merge a contact into itself'; end if;
  if exists (select 1 from contact where contact_id in (p_survivor, p_loser) and merged_into is not null) then
    raise exception 'both contacts must be active';
  end if;
  update contact_source_link set contact_id = p_survivor, flagged = flagged or p_flagged where contact_id = p_loser;
  update contact_identifier  set contact_id = p_survivor where contact_id = p_loser;
  update interaction         set contact_id = p_survivor where contact_id = p_loser;
  update consent_record      set contact_id = p_survivor where contact_id = p_loser;
  update review_queue set status = 'merged', decided_at = now()
    where status = 'pending' and ((contact_id = p_loser and candidate_contact_id = p_survivor)
                               or (contact_id = p_survivor and candidate_contact_id = p_loser));
  -- golden record survivorship: keep the survivor's values, fill its gaps from the loser
  -- the email is unique, so if the survivor has none it is MOVED from the loser (and logged)
  if (select email_norm from contact where contact_id = p_survivor) is null then
    select email_norm into v_email from contact where contact_id = p_loser;
    if v_email is not null then
      update contact set email_norm = null where contact_id = p_loser;
      update contact set email_norm = v_email where contact_id = p_survivor;
    end if;
  end if;
  update contact s set
    first_name = coalesce(s.first_name, l.first_name),
    last_name  = coalesce(s.last_name,  l.last_name),
    phone_norm = coalesce(s.phone_norm, l.phone_norm),
    city       = coalesce(s.city,       l.city)
  from contact l where s.contact_id = p_survivor and l.contact_id = p_loser;
  update contact set merged_into = p_survivor, merged_at = now() where contact_id = p_loser;
  update contact set merged_into = p_survivor where merged_into = p_loser;  -- keep chains short
  insert into merge_log (survivor_id, merged_id, match_pass, reason, flagged, moved_email)
  values (p_survivor, p_loser, p_pass, p_reason, p_flagged, v_email);
end $$;

create function unmerge_contact(p_loser bigint)
returns void language plpgsql as $$
declare v_survivor bigint; v_email text;
begin
  select merged_into into v_survivor from contact where contact_id = p_loser;
  if v_survivor is null then raise exception 'contact % is not merged', p_loser; end if;
  select moved_email into v_email from merge_log
    where merged_id = p_loser and undone_at is null order by merged_at desc limit 1;
  if v_email is not null then
    update contact set email_norm = null where contact_id = v_survivor and email_norm = v_email;
    update contact set email_norm = v_email where contact_id = p_loser;
  end if;
  -- give back every source row that was originally resolved into the loser
  update contact_source_link set contact_id = p_loser where original_contact_id = p_loser;
  update contact_identifier i set contact_id = p_loser from contact_source_link l
    where l.original_contact_id = p_loser and i.source_name = l.source_name and i.source_row_id = l.source_row_id;
  update interaction i set contact_id = p_loser from contact_source_link l
    where l.original_contact_id = p_loser and i.source_name = l.source_name and i.source_row_id = l.source_row_id;
  update consent_record c set contact_id = p_loser from contact_source_link l
    where l.original_contact_id = p_loser and c.source_name = l.source_name and c.source_row_id = l.source_row_id;
  update contact set merged_into = null, merged_at = null where contact_id = p_loser;
  update merge_log set undone_at = now() where merged_id = p_loser and undone_at is null;
end $$;

-- =====================================================================
-- DERIVED ATTRIBUTES (views). Every number on screen comes from here.
-- =====================================================================

-- Current consent per contact and channel = the most recent record.
create view contact_consent with (security_invoker = true) as
select distinct on (contact_id, channel)
  contact_id, channel, status, captured_at, confirmed_at, source_name
from consent_record
order by contact_id, channel, captured_at desc, consent_id desc;

-- Dogs are derived from interactions (bookings and vet visits carry the dog).
create view contact_dog with (security_invoker = true) as
select contact_id,
       min(dog_name) as dog_name,
       max(dog_breed) as breed,
       max(microchip) as microchip,
       count(*) as visits,
       max(occurred_at) as last_seen_at
from interaction
where dog_name is not null
group by contact_id, lower(dog_name);

create view contact_profile with (security_invoker = true) as
with ia as (
  select
    c.contact_id,
    min(i.occurred_at)                                                     as first_seen_at,
    max(i.occurred_at)                                                     as last_interaction_at,
    min(i.occurred_at) filter (where i.service_line <> 'shelter')          as first_paid_at,
    max(i.occurred_at) filter (where i.service_line <> 'shelter')          as last_paid_at,
    count(*) filter (where i.service_line <> 'shelter')                    as paid_count,
    count(*) filter (where i.service_line <> 'shelter'
                       and i.occurred_at >= now() - interval '365 days')    as frequency_12m,
    coalesce(sum(i.amount_eur) filter (where i.service_line <> 'shelter'), 0) as total_value_eur,
    coalesce(sum(i.amount_eur) filter (where i.service_line <> 'shelter'
                       and i.occurred_at >= now() - interval '365 days'), 0) as value_12m_eur,
    bool_or(i.type = 'boarding')       as uses_boarding,
    bool_or(i.type = 'grooming')       as uses_grooming,
    bool_or(i.type = 'daycare')        as uses_daycare,
    bool_or(i.service_line = 'vet')    as uses_vet,
    bool_or(i.service_line = 'retail') as uses_shop,
    bool_or(i.type = 'adoption_application') as is_adoption_applicant,
    bool_or(i.type = 'adoption_application' and i.detail = 'adopted') as is_adopter,
    count(distinct i.service_line) filter (where i.service_line <> 'shelter') as service_lines,
    min(i.next_due_at) filter (where i.next_due_at >= current_date)       as next_vet_due,
    mode() within group (order by extract(isodow from i.occurred_at))
      filter (where i.type = 'grooming')                                   as grooming_weekday
  from contact c
  left join interaction i on i.contact_id = c.contact_id
  where c.merged_into is null
  group by c.contact_id
),
src as (
  select contact_id, array_agg(distinct source_name order by source_name) as sources, count(*) as source_rows
  from contact_source_link group by contact_id
),
acq as (
  select distinct on (contact_id) contact_id, source_name as acquisition_source
  from interaction order by contact_id, occurred_at, interaction_id
),
base as (
  select
    c.first_name, c.last_name,
    trim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')) as full_name,
    c.email_norm, c.phone_norm, c.city, c.created_at,
    ia.*,
    s.sources, s.source_rows,
    a.acquisition_source,
    (current_date - ia.last_interaction_at::date) as days_since_last_interaction,
    (current_date - ia.last_paid_at::date)        as days_since_last_purchase,
    (current_date - ia.first_paid_at::date)       as days_since_first_purchase,
    ce.status = 'granted' as consent_email,
    ce.captured_at as consent_email_captured_at,
    ce.confirmed_at as consent_email_confirmed_at,
    cs.status = 'granted' as consent_sms,
    (select count(*) from contact_dog d where d.contact_id = c.contact_id) as dogs_count
  from contact c
  join ia on ia.contact_id = c.contact_id
  left join src s on s.contact_id = c.contact_id
  left join acq a on a.contact_id = c.contact_id
  left join contact_consent ce on ce.contact_id = c.contact_id and ce.channel = 'email'
  left join contact_consent cs on cs.contact_id = c.contact_id and cs.channel = 'sms'
),
scored as (
  select b.*,
    -- lifecycle stage, derived (never typed in)
    case
      when b.paid_count = 0 then 'prospect'
      when b.days_since_last_purchase > 365 then 'lapsed'
      when b.paid_count = 1 then 'new_customer'
      else 'repeat'
    end as lifecycle_stage,
    -- RFM scores 1..5 among paying contacts
    case when b.paid_count > 0 then ntile(5) over (partition by b.paid_count > 0 order by b.last_paid_at) end as r_score,
    case when b.paid_count > 0 then ntile(5) over (partition by b.paid_count > 0 order by b.paid_count, b.total_value_eur) end as f_score,
    case when b.paid_count > 0 then ntile(5) over (partition by b.paid_count > 0 order by b.total_value_eur) end as m_score,
    case when b.paid_count > 0 then ntile(10) over (partition by b.paid_count > 0 order by b.total_value_eur desc) end as value_decile
  from base b
)
select s.*,
  coalesce(s.consent_email, false) and s.email_norm is not null as email_reachable,
  coalesce(s.consent_sms, false)   and s.phone_norm is not null as sms_reachable,
  -- value cluster (RFM)
  case
    when s.paid_count = 0 then 'Prospects'
    when s.lifecycle_stage = 'lapsed' and s.m_score >= 4 then 'Cannot lose them'
    when s.lifecycle_stage = 'lapsed' then 'Hibernating'
    when s.lifecycle_stage = 'new_customer' then 'New customers'
    when s.r_score >= 4 and s.f_score >= 4 and s.m_score >= 4 then 'Champions'
    when s.f_score >= 3 and s.m_score >= 3 then 'Loyal'
    when s.r_score <= 2 then 'At risk'
    else 'Promising'
  end as value_cluster,
  -- service persona (what they use us for)
  case
    when s.paid_count = 0 and s.is_adoption_applicant then 'Shelter community'
    when s.paid_count = 0 then 'Unknown'
    when s.service_lines = 3 then 'Full-service family'
    when (s.uses_boarding or s.uses_grooming or s.uses_daycare) and s.uses_vet then 'Care + vet'
    when (s.uses_boarding or s.uses_grooming or s.uses_daycare) and s.uses_shop then 'Care + shop'
    when s.uses_boarding or s.uses_grooming or s.uses_daycare then 'Care only'
    when s.uses_vet and s.uses_shop then 'Vet + shop'
    when s.uses_vet then 'Vet only'
    else 'Shop only'
  end as service_persona
from scored s;

-- =====================================================================
-- AUDIENCES. Consent is enforced HERE, at the bottom of every query.
-- The segment builder can only read these two views, so no checkbox in the
-- interface can ever put a non-consented contact into an audience.
-- =====================================================================
create view audience_email with (security_invoker = true) as
select * from contact_profile where email_reachable;

create view audience_sms with (security_invoker = true) as
select * from contact_profile where sms_reachable;

-- Shelter dogs with their adopter (derived from adoption applications).
create view shelter_dog_view with (security_invoker = true) as
select d.*,
       a.application_id as adoption_application_id,
       l.contact_id     as adopter_contact_id,
       (select count(*) from source_adoptions x where x.shelter_dog_id = d.shelter_dog_id) as applications
from shelter_dog d
left join source_adoptions a on a.shelter_dog_id = d.shelter_dog_id and a.status = 'adopted'
left join contact_source_link l on l.source_name = 'adoptions' and l.source_row_id = a.application_id;

-- Identity resolution: rows per pass and method.
create view identity_pass_summary with (security_invoker = true) as
select match_pass, match_method, count(*) as source_rows, count(*) filter (where flagged) as flagged_rows
from contact_source_link
group by match_pass, match_method
order by match_pass, match_method;

-- =====================================================================
-- DATA QUALITY: the six numbers, each with its denominator.
-- =====================================================================
create view dq_summary with (security_invoker = true) as
with p as (select * from contact_profile),
src as (
  select (select count(*) from source_bookings) + (select count(*) from source_vet)
       + (select count(*) from source_shop) + (select count(*) from source_adoptions) as total_source_rows
)
select
  (select count(*) from p)                                                         as active_contacts,
  (select count(*) from p where email_norm is not null)                            as with_usable_email,
  (select count(*) from p where consent_email or consent_sms)                      as with_consent,
  (select count(*) from p where email_reachable)                                   as email_reachable,
  (select total_source_rows from src)                                              as total_source_rows,
  (select count(*) from contact_source_link) - (select count(*) from p)          as source_rows_collapsed,
  (select count(*) from contact where merged_into is not null)                     as contacts_merged,
  (select count(*) from contact_source_link where duplicate_of_row_id is not null) as exact_duplicate_rows,
  (select total_source_rows from src) - (select count(*) from contact_source_link) as unlinked_source_rows,
  (select count(*) from review_queue where status = 'pending')                     as pending_review_rows,
  (select count(*) from p where last_interaction_at is null
                             or last_interaction_at < now() - interval '24 months') as stale_24m,
  (select count(*) from p where not email_reachable and not sms_reachable)          as reachable_on_no_channel;

-- =====================================================================
-- ACCESS. The data is synthetic and the site is public (read-only).
-- Since Oct 2026 Supabase no longer exposes new tables automatically, so we
-- grant explicitly. RLS is ON with a read-only policy for visitors (anon).
-- Writes (saving segments, review decisions) only happen on the server with
-- the service role key, which bypasses RLS and never reaches the browser.
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['source_bookings','source_vet','source_shop','source_adoptions','contact',
    'contact_identifier','contact_source_link','interaction','consent_record','merge_log','review_queue',
    'shelter_dog','segment']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "public read" on %I for select to anon, authenticated using (true)', t);
    execute format('grant select on %I to anon, authenticated', t);
    execute format('grant select, insert, update, delete on %I to service_role', t);
  end loop;
end $$;

grant select on contact_consent, contact_dog, contact_profile, audience_email, audience_sms,
  shelter_dog_view, identity_pass_summary, dq_summary to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to service_role;
revoke execute on function merge_contacts(bigint, bigint, int, text, boolean) from public, anon, authenticated;
revoke execute on function unmerge_contact(bigint) from public, anon, authenticated;
grant execute on function merge_contacts(bigint, bigint, int, text, boolean) to service_role;
grant execute on function unmerge_contact(bigint) to service_role;

-- =====================================================================
-- PRESET SEGMENTS (definitions only; the rows are computed live).
-- =====================================================================
insert into segment (name, description, channel, criteria, activation_play, is_preset) values
('Groomed with us, never seen by our vets',
 'Active care customers who use grooming but have never booked a vet visit.',
 'email', '{"usesServices":["grooming"],"neverServices":["vet"],"lifecycle":["new_customer","repeat"]}',
 'Cross-sell: first vet check-up offer, built from our own base (people like them use both).', true),
('Win-back: no visit in 9 months',
 'Consented contacts with no interaction of any kind in the last 270 days.',
 'email', '{"minDaysSinceLast":270}',
 'Reactivation with a defined stop: 2 emails max; whoever ignores both is suppressed for 6 months.', true),
('Vaccination due in the next 30 days',
 'Dogs whose next vaccination falls within 30 days. Sent by SMS, the channel the clinic collected consent for.',
 'sms', '{"vetDueWithinDays":30}',
 'Replenishment-style reminder at the right moment: the easiest revenue in the CRM.', true),
('Adoption applicants who never bought',
 'Prospects from the shelter form with email consent and no paid service yet.',
 'email', '{"lifecycle":["prospect"],"adoptionApplicant":true}',
 'Conversion sequence: new-adopter welcome pack (first grooming + check-up). The only audience where a discount is justified.', true),
('VIP: top 10% by value',
 'Top value decile among paying contacts.',
 'email', '{"topValueDecile":1}',
 'No discount. Priority booking for boarding at Christmas and summer: costs nothing, protects margin.', true),
('Re-permission: old unconfirmed consent',
 'Email consent captured more than 24 months ago and never confirmed by double opt-in.',
 'email', '{"consentOlderThanDays":730,"consentUnconfirmed":true}',
 'Re-permission email before the law decides for us.', true);
