-- Phase 19 clean-up: removes journey sends that went out with another segment's text by mistake
-- (the composer kept the Champions text when moving between send pages).
-- In demo mode nothing left the CRM: this only deletes the record. Its messages go too (on delete cascade),
-- so those people are back to "to send" in the journey and the 30-day limit no longer counts that send.
delete from campaign
where kind = 'journey'
  and subject not ilike 'How did %';
