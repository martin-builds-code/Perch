-- Supabase's safe-update guard requires a predicate even for a singleton table.
create or replace function art003.bump_catalogue() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update art003.catalogue_clock set version=version+1 where singleton;
  return null;
end;
$$;
