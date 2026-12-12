-- =====================================================================
-- Phase 14 migration: run ONCE in Supabase > SQL Editor.
-- Keeps all your current data. It (1) removes the old adoption/shelter/vet/shop
-- tables of the first version, (2) adds the campaign tables, (3) updates the merge
-- functions so messages follow a person when two persons are merged.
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

do $$
declare t text;
begin
  foreach t in array array['campaign','campaign_message'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "public read" on %I for select to anon, authenticated using (true)', t);
    execute format('grant select on %I to anon, authenticated', t);
    execute format('grant select, insert, update, delete on %I to service_role', t);
  end loop;
end $$;
grant usage, select on all sequences in schema public to service_role;

create or replace function merge_persons(p_survivor text, p_loser text, p_reason text)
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

create or replace function unmerge_person(p_loser text)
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
