-- Owner review decision for the ART-002 fixture. Preserve both stored variants.
with retired as (
  update art003.assets set active=false
  where id='virgin-a350-fixture' and revision=1 and active
  returning id,revision,type_code,brand
), audited as (
  insert into art003.audit(action,target,reason)
  select 'reject',id||'/r'||revision,'Owner rejected the ART-002 fixture: Virgin Atlantic is misspelled on the tail.'
  from retired
)
insert into art003.groups(visual_type,brand,encounters,first_seen,last_seen)
select type_code,brand,0,clock_timestamp(),clock_timestamp() from retired
on conflict(visual_type,brand) do update set retry_after=null;
