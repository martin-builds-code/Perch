-- Apply only to the dedicated disposable ART-003A Preview project.
create schema art003;
revoke all on schema art003 from public, anon, authenticated;

create table art003.assets (
  id text not null check (id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  revision integer not null check (revision > 0),
  type_code text not null check (type_code ~ '^([A-Z][A-Z0-9]{1,3}|GENERIC|HELI)$'),
  brand text not null check (brand ~ '^([A-Z]{3}|NEUTRAL|AIRBUS)$'),
  manufacturer text not null check (char_length(manufacturer) between 1 and 80),
  model text not null check (char_length(model) between 1 and 80),
  active boolean not null default false,
  provenance text not null check (char_length(provenance) between 1 and 240),
  asset jsonb not null check (jsonb_typeof(asset) = 'object' and octet_length(asset::text) <= 8192),
  primary key (id, revision)
);
create unique index assets_active_id on art003.assets(id) where active;
create unique index assets_active_visual on art003.assets(type_code, brand) where active;

create table art003.aliases (
  type_code text primary key check (type_code ~ '^[A-Z][A-Z0-9]{1,3}$'),
  visual_type text not null check (visual_type ~ '^[A-Z][A-Z0-9]{1,3}$' and visual_type <> type_code),
  reason text not null check (char_length(reason) between 1 and 240)
);

create table art003.groups (
  visual_type text not null check (visual_type ~ '^[A-Z][A-Z0-9]{1,3}$'),
  brand text not null check (brand ~ '^([A-Z]{3}|NEUTRAL|AIRBUS)$'),
  encounters bigint not null check (encounters > 0),
  first_seen timestamptz not null,
  last_seen timestamptz not null,
  failure_count integer not null default 0 check (failure_count >= 0),
  retry_after timestamptz,
  primary key (visual_type, brand)
);
create index groups_rank on art003.groups(encounters desc, first_seen, visual_type, brand);
create table art003.encounters (
  visual_type text not null,
  brand text not null,
  aircraft_hash bytea not null,
  counted_at timestamptz not null,
  primary key (visual_type, brand, aircraft_hash)
);
create index encounters_expiry on art003.encounters(counted_at);
create table art003.control (
  singleton boolean primary key default true check (singleton),
  digest bytea not null check (octet_length(digest) = 32)
);

alter table art003.assets enable row level security;
alter table art003.aliases enable row level security;
alter table art003.groups enable row level security;
alter table art003.encounters enable row level security;
alter table art003.control enable row level security;

create function public.art003_catalogue() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'entries', coalesce((select jsonb_agg(to_jsonb(a) order by id) from
      (select id, revision, type_code, brand, manufacturer, model, provenance, asset
       from art003.assets where active order by id limit 129) a),'[]'::jsonb),
    'aliases', coalesce((select jsonb_object_agg(type_code,visual_type) from
      (select type_code,visual_type from art003.aliases order by type_code limit 129) a),'{}'::jsonb));
$$;

-- Missing assets are derived on read, so publishing/replacing an asset cannot
-- erase encounter counts or leave an outdated queue status.
create function art003_missing(t text, b text) returns text[]
language sql stable set search_path = ''
as $$
  select case when not branded and b <> 'NEUTRAL'
      then case when neutral then array[b] else array['NEUTRAL',b] end
      when b = 'NEUTRAL' and not neutral then array['NEUTRAL']
      else array[]::text[] end
  from (select
    exists(select 1 from art003.assets a where a.active and a.type_code=t and a.brand='NEUTRAL') neutral,
    exists(select 1 from art003.assets a where a.active and a.type_code=t and a.brand=b) branded
  ) x;
$$;

create function public.art003_ranked(n integer default 20) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(q) order by encounters desc,first_seen,visual_type,brand),'[]'::jsonb)
  from (select g.*, m.missing, 'unresolved'::text as status
    from art003.groups g cross join lateral (select public.art003_missing(g.visual_type,g.brand) missing) m
    where cardinality(m.missing)>0
    order by encounters desc,first_seen,visual_type,brand limit least(50,greatest(0,coalesce(n,20)))) q;
$$;

-- No HTTP route accepts encounters from a browser. The capability below is
-- intended solely for a trusted server snapshot producer; it is unset in 003A.
create function public.art003_record(capability text, batch jsonb) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  ts timestamptz := clock_timestamp();
  accepted integer;
begin
  if length(capability) <> 64 or not exists
    (select 1 from art003.control where digest=sha256(convert_to(capability,'UTF8'))) then
    raise exception 'ART003 capability required' using errcode='42501';
  end if;
  if jsonb_typeof(batch) <> 'array' or jsonb_array_length(batch)>256 or octet_length(batch::text)>40000 then
    raise exception 'invalid batch';
  end if;
  -- Bound retention work and avoid rewriting recently counted identities.
  delete from art003.encounters e where (e.visual_type,e.brand,e.aircraft_hash) in (
    select visual_type,brand,aircraft_hash from art003.encounters
    where counted_at<ts-interval '2 hours' order by counted_at limit 256);
  with input as (
    select distinct x.t,x.b,sha256(convert_to(capability||x.h,'UTF8')) as hash
    from jsonb_to_recordset(batch) as x(t text,b text,h text)
    where x.t ~ '^[A-Z][A-Z0-9]{1,3}$' and x.b ~ '^([A-Z]{3}|NEUTRAL|AIRBUS)$'
      and x.h ~ '^[0-9a-f]{6}$' and cardinality(public.art003_missing(x.t,x.b))>0
  ), counted as (
    insert into art003.encounters as e (visual_type,brand,aircraft_hash,counted_at)
    select t,b,hash,ts from input order by t,b,hash
    on conflict(visual_type,brand,aircraft_hash) do update set counted_at=excluded.counted_at
    where e.counted_at<=excluded.counted_at-interval '60 minutes'
    returning visual_type,brand
  ), updated as (
    insert into art003.groups as g (visual_type,brand,encounters,first_seen,last_seen)
    select visual_type,brand,count(*),ts,ts from counted group by visual_type,brand
    order by visual_type,brand
    on conflict(visual_type,brand) do update set encounters=g.encounters+excluded.encounters,
      first_seen=least(g.first_seen,excluded.first_seen),last_seen=greatest(g.last_seen,excluded.last_seen)
    returning encounters
  ) select count(*) into accepted from updated;
  return accepted;
end;
$$;
revoke execute on function public.art003_catalogue(), public.art003_ranked(integer),
  public.art003_missing(text,text),public.art003_record(text,jsonb) from public, anon, authenticated;
grant execute on function public.art003_catalogue(),public.art003_record(text,jsonb) to anon;
