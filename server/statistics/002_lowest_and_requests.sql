begin;
alter table aero_stats.locations add column lowest_enabled boolean not null default false,
  add column lowest_reset_digest bytea check (octet_length(lowest_reset_digest)=32);
create table aero_stats.lowest_records (
  location uuid primary key references aero_stats.locations,
  observed timestamptz not null,
  height_ft numeric not null check (height_ft > 0 and height_ft <= 60000),
  basis text not null check (basis in ('geometric','barometric')),
  flight text check (length(flight)<=8),
  aircraft_type text check (length(aircraft_type)<=4),
  operator text check (length(operator)<=120),
  distance_km double precision not null check (distance_km between 0 and 0.75)
);
alter table aero_stats.lowest_records enable row level security;
revoke all on aero_stats.lowest_records from public,anon,authenticated;

create function public.aero_stats_ingest_lowest(p_location uuid,p_capability text,p_snapshot timestamptz,p_batch jsonb,p_lowest jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  site aero_stats.locations%rowtype;
  n integer;
  candidate aero_stats.lowest_records%rowtype;
begin
  select * into site from aero_stats.locations where id=p_location
    and writer=sha256(convert_to(p_capability,'UTF8')) for update;
  if not found then raise exception 'stats capability required' using errcode='42501'; end if;
  n := public.aero_stats_ingest(p_location,p_capability,p_snapshot,p_batch);
  if not site.collecting or not site.lowest_enabled or p_lowest is null or
    p_snapshot<=site.last_snapshot or not exists (
      select 1 from aero_stats.locations where id=p_location and last_snapshot=p_snapshot
    ) then return n; end if;
  candidate := jsonb_populate_record(null::aero_stats.lowest_records,p_lowest);
  if candidate.observed>p_snapshot or candidate.observed<=p_snapshot-interval '2 minutes' then return n; end if;
  insert into aero_stats.lowest_records as r values
    (p_location,candidate.observed,candidate.height_ft,candidate.basis,candidate.flight,
     candidate.aircraft_type,candidate.operator,candidate.distance_km)
  on conflict(location) do update set
    observed=excluded.observed,height_ft=excluded.height_ft,basis=excluded.basis,flight=excluded.flight,
    aircraft_type=excluded.aircraft_type,operator=excluded.operator,distance_km=excluded.distance_km
  where excluded.height_ft<r.height_ft;
  return n;
end $$;

create function public.aero_stats_read_lowest(p_location uuid,p_capability text,p_days integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  aggregate jsonb := public.aero_stats_read(p_location,p_capability,p_days);
begin
  return aggregate || (select jsonb_build_object('lowestEnabled', l.lowest_enabled, 'lowest',
    (select to_jsonb(r)-'location' from aero_stats.lowest_records r where r.location=l.id and l.lowest_enabled))
    from aero_stats.locations l where l.id=p_location);
end $$;

create function public.aero_stats_clear_lowest(p_location uuid,p_capability text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform 1 from aero_stats.locations where id=p_location and lowest_enabled
    and lowest_reset_digest=sha256(convert_to(p_capability,'UTF8')) for update;
  if not found then raise exception 'reset capability required' using errcode='42501'; end if;
  delete from aero_stats.lowest_records where location=p_location;
  return true;
end $$;

create function public.art003_owner_requests(capability text, fulfilled boolean, page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if capability !~ '^[a-f0-9]{64}$' or not exists(
    select 1 from art003.gateway where digest=sha256(convert_to(capability,'UTF8'))
    union all select 1 from art003.storage_gateway where digest=sha256(convert_to(capability,'UTF8'))
  ) then raise exception 'artwork gateway required' using errcode='42501'; end if;
  return (with requests as materialized (
    select g.*, art003.pending(g.visual_type,g.brand) as missing,
      exists(select 1 from art003.claims c where c.visual_type=g.visual_type and c.brand=g.brand
        and c.status='claimed' and c.expires_at>now()) as leased
    from art003.groups g
    where not exists (select 1 from art003.request_corrections c
      where (c.visual_type,c.brand)=(g.visual_type,g.brand) and not c.reopened)
      and not exists (select 1 from art003.demand_redirects d
        where (d.visual_type,d.brand)=(g.visual_type,g.brand))
  ), request_page as (
    select visual_type,brand,encounters,missing,leased,override_reason,retry_after,first_seen
    from requests where (cardinality(missing)=0)=fulfilled
    order by override_reason is null,encounters desc,first_seen,visual_type,brand
    offset greatest(0,least(page,9999))*25 limit 25
  ) select jsonb_build_object(
    'outstanding',(select count(*) from requests where cardinality(missing)>0),
    'fulfilled',(select count(*) from requests where cardinality(missing)=0),
    'total',(select count(*) from requests),
    'items',(select coalesce(jsonb_agg(to_jsonb(w) order by override_reason is null,
       encounters desc,first_seen,visual_type,brand),'[]'::jsonb) from request_page w)));
end $$;

revoke all on function public.aero_stats_ingest_lowest(uuid,text,timestamptz,jsonb,jsonb),
  public.aero_stats_read_lowest(uuid,text,integer),public.aero_stats_clear_lowest(uuid,text),
  public.art003_owner_requests(text,boolean,integer) from public,authenticated;
grant execute on function public.aero_stats_ingest_lowest(uuid,text,timestamptz,jsonb,jsonb),
  public.aero_stats_read_lowest(uuid,text,integer),public.aero_stats_clear_lowest(uuid,text),
  public.art003_owner_requests(text,boolean,integer) to anon;
commit;
