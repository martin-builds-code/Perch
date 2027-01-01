-- Apply after the ART-004 owner review and AERO-REM owner request list.
begin;
create table art003.request_cancellations (
  visual_type text not null,
  brand text not null,
  generation integer not null check (generation > 0),
  cancelled_at timestamptz not null,
  primary key (visual_type,brand),
  foreign key (visual_type,brand) references art003.groups
);
alter table art003.request_cancellations enable row level security;
revoke all on art003.request_cancellations from public,anon,authenticated;

create function art003.cancel_request(t text,b text,expected integer,at_time timestamptz)
returns jsonb language plpgsql set search_path='' as $$
declare missing text[];
begin
  -- The owner dispatch already holds the same lock as recording, claiming and publishing.
  if not exists(select 1 from art003.groups g left join art003.request_cancellations c
    using (visual_type,brand) where (g.visual_type,g.brand)=(t,b)
    and coalesce(c.generation,0)=expected) then return '{"error":"request-changed"}'; end if;
  missing := art003.pending(t,b);
  if coalesce(cardinality(missing),0)=0 then return '{"error":"request-changed"}'; end if;
  if exists(select 1 from art003.claims c where c.visual_type=t and c.status='claimed'
    and c.expires_at>at_time and (c.brand=b or c.requested && missing))
    then return '{"error":"request-claimed"}'; end if;
  insert into art003.request_cancellations(visual_type,brand,generation,cancelled_at)
    values(t,b,expected+1,at_time)
    on conflict(visual_type,brand) do update set generation=excluded.generation,cancelled_at=excluded.cancelled_at;
  return '{"ok":true}';
end;
$$;
revoke all on function art003.cancel_request(text,text,integer,timestamptz) from public,anon,authenticated;

do $$
declare
  pending_sql text := pg_get_functiondef('art003.pending(text,text)'::regprocedure);
  manage_sql text := pg_get_functiondef('public.art003_manage(text,text,jsonb)'::regprocedure);
  owner_sql text := pg_get_functiondef('public.art003_owner_requests(text,boolean,integer)'::regprocedure);
  dispatch text := 'if operation=''cleanup'' then';
  replacement text := 'replacement_revision=excluded.replacement_revision;';
  owner_from text := 'from art003.groups g' || chr(10) || '    where not exists';
  owner_cols text := 'select visual_type,brand,encounters,missing,leased,override_reason,retry_after,first_seen';
begin
  if position('select case when exists' in pending_sql)=0 or position(dispatch in manage_sql)=0
    or position('timestamp_now := clock_timestamp();' in manage_sql)=0 or position(replacement in manage_sql)=0
    or position(owner_from in owner_sql)=0 or position(owner_cols in owner_sql)=0
    then raise exception 'Unexpected artwork cancellation baseline'; end if;
  execute replace(pending_sql,'select case when exists',$pending$
    select case when exists(select 1 from art003.groups g join art003.request_cancellations c
      using(visual_type,brand) where (g.visual_type,g.brand)=(t,b) and g.last_seen<=c.cancelled_at)
      then array[]::text[] when exists$pending$);
  execute replace(replace(manage_sql,dispatch,$dispatch$
    if operation='cancel-request' then
      if coalesce(t,'') !~ '^[A-Z][A-Z0-9]{1,3}$' or coalesce(b,'') !~ '^([A-Z]{3}|NWAA|NEUTRAL|AIRBUS)$'
        or coalesce(data->>'generation','') !~ '^[0-9]{1,9}$' then return '{"error":"invalid-group"}'; end if;
      return art003.cancel_request(t,b,(data->>'generation')::integer,timestamp_now);
    elsif operation='cleanup' then$dispatch$),replacement,$replace$
      replacement_revision=excluded.replacement_revision,
      last_seen=case when exists(select 1 from art003.request_cancellations c
        where (c.visual_type,c.brand)=(excluded.visual_type,excluded.brand))
        then excluded.last_seen else art003.groups.last_seen end;$replace$);
  execute replace(replace(replace(owner_sql,'select g.*, art003.pending',
    'select g.*, coalesce(k.generation,0) generation, art003.pending'),
    owner_from,$owner$from art003.groups g left join art003.request_cancellations k using(visual_type,brand)
    where (k.cancelled_at is null or g.last_seen>k.cancelled_at) and not exists$owner$),
    owner_cols,owner_cols||',generation');
end;
$$;
commit;
