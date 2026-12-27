-- Production only. Configure the dedicated Auth user's verified UUID separately.
-- Anonymous Storage write permissions remain closed.
create table art003.production_storage_writer (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null references auth.users(id) on delete cascade
);
alter table art003.production_storage_writer enable row level security;
revoke all on art003.production_storage_writer from anon, authenticated;

create function art003.production_storage_access(operation text,bucket text,object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select bucket='aero-art003-delivery'
    and exists(select 1 from art003.production_storage_writer where user_id=(select auth.uid()))
    and art003.storage_access(operation,bucket,object_name)
    and case operation
      when 'write' then exists (
        select 1 from art003.uploads u join art003.claims c on c.id=u.claim
        where object_name in (u.png,u.webp) and c.status='claimed' and c.expires_at>now()
      )
      when 'delete' then true
      when 'read' then exists (
        select 1 from art003.uploads u where object_name in (u.png,u.webp)
          and u.state in ('staged','discarded')
      )
      else false
    end;
$$;
revoke all on function art003.production_storage_access(text,text,text) from public, anon, authenticated;
grant execute on function art003.production_storage_access(text,text,text) to authenticated;

create policy art003_production_writer_select on storage.objects for select to authenticated
using (bucket_id='aero-art003-delivery' and art003.production_storage_access('read',bucket_id,name));
create policy art003_production_writer_insert on storage.objects for insert to authenticated
with check (bucket_id='aero-art003-delivery' and art003.production_storage_access('write',bucket_id,name));
create policy art003_production_writer_cleanup on storage.objects for delete to authenticated
using (bucket_id='aero-art003-delivery' and art003.production_storage_access('delete',bucket_id,name));
-- No update policy. Discarded staging objects may be deleted only after the
-- existing grace period and only while unreferenced by the catalogue.
