begin;
create schema aero_stats;
revoke all on schema aero_stats from public, anon, authenticated;

create table aero_stats.locations (
  id uuid primary key,
  reader bytea not null check (octet_length(reader)=32),
  writer bytea not null check (octet_length(writer)=32 and writer<>reader),
  collecting boolean not null default false,
  horizontal_record boolean not null default false,
  started_at timestamptz,
  last_snapshot timestamptz
);
create table aero_stats.encounter_keys (
  location uuid references aero_stats.locations,
  token text check (token ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  primary key(location,token)
);
create index on aero_stats.encounter_keys(location,expires_at);

create table aero_stats.hours (
  location uuid references aero_stats.locations,
  hour timestamptz,
  minutes bit(60) not null,
  encounters bigint not null check (encounters>=0),
  barometric real,
  geometric real,
  primary key(location,hour)
);
create table aero_stats.dimensions (
  location uuid references aero_stats.locations,
  day date,
  dimension text check (dimension in ('type','operator','manufacturer','artwork')),
  label text check (length(label) between 1 and 120),
  encounters bigint not null check (encounters>0),
  primary key(location,day,dimension,label)
);
create table aero_stats.horizontal_records (
  location uuid primary key references aero_stats.locations,
  observed_hour timestamptz not null,
  km double precision not null check (km between 0 and 15)
);

alter table aero_stats.locations enable row level security;
alter table aero_stats.encounter_keys enable row level security;
alter table aero_stats.hours enable row level security;
alter table aero_stats.dimensions enable row level security;
alter table aero_stats.horizontal_records enable row level security;

create function public.aero_stats_ingest(p_location uuid, p_capability text, p_snapshot timestamptz, p_batch jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  site aero_stats.locations%rowtype;
  ts timestamptz := clock_timestamp();
  bucket timestamptz := date_trunc('hour',p_snapshot,'UTC');
  local_day date := (p_snapshot at time zone 'Europe/London')::date;
  minute_index integer := extract(minute from p_snapshot at time zone 'UTC');
  admitted integer;
  baro real;
  geom real;
  closest double precision;
  closest_hour timestamptz;
begin
  select * into site from aero_stats.locations
    where id=p_location and writer=sha256(convert_to(p_capability,'UTF8')) for update;
  if not found then raise exception 'stats capability required' using errcode='42501'; end if;
  if not site.collecting then return 0; end if;

  delete from aero_stats.encounter_keys where location=p_location and token in (
    select token from aero_stats.encounter_keys where location=p_location and expires_at<=ts-interval '4 minutes'
    order by expires_at limit 2048
  );
  if p_snapshot is null or p_snapshot<=ts-interval '2 minutes' or p_snapshot>ts
    or p_snapshot<=site.last_snapshot then return 0; end if;
  if jsonb_typeof(p_batch) is distinct from 'array' or jsonb_array_length(p_batch)>1000
    or octet_length(p_batch::text)>400000 then raise exception 'invalid statistics batch'; end if;

  with eligible as (
    select distinct on (token) token, observed, aircraft_type, operator, manufacturer, artwork, barometric, geometric, km
    from jsonb_to_recordset(p_batch) as r(token text, observed timestamptz,
      aircraft_type text, operator text, manufacturer text, artwork text,
      barometric real, geometric real, km double precision)
    where token ~ '^[a-f0-9]{64}$' and observed<=p_snapshot and observed>p_snapshot-interval '2 minutes'
    order by token,observed desc, aircraft_type,operator,manufacturer,artwork,barometric,geometric,km
  ), counted as (
    insert into aero_stats.encounter_keys as k(location,token,expires_at)
    select p_location,token,observed+interval '60 minutes' from eligible
    on conflict(location,token) do update set expires_at=excluded.expires_at
      where k.expires_at<=excluded.expires_at-interval '60 minutes'
    returning token
  ), updated as (
    insert into aero_stats.dimensions as d
    select p_location,local_day,dimension,label,count(*)
    from eligible join counted using(token)
    cross join lateral (values
      ('type',case when aircraft_type ~ '^[A-Z][A-Z0-9]{1,3}$' then aircraft_type else 'Unknown' end),
      ('operator',coalesce(nullif(left(operator,120),''),'Unknown')),
      ('manufacturer',coalesce(nullif(left(manufacturer,48),''),'Unknown')),
      ('artwork',case when artwork in ('Branded match','Type-correct neutral','Generic fallback') then artwork else 'Missing / error' end)
    ) as v(dimension,label)
    group by dimension,label
    on conflict(location,day,dimension,label) do update set encounters=d.encounters+excluded.encounters
  )
  select (select count(*) from counted),
    min(barometric) filter(where barometric between -1500 and 60000),
    min(geometric) filter(where geometric between -1500 and 60000),
    (array_agg(km order by km,observed) filter(where km between 0 and 15))[1],
    date_trunc('hour',(array_agg(observed order by km,observed) filter(where km between 0 and 15))[1],'UTC')
  into admitted,baro,geom,closest,closest_hour from eligible;

  insert into aero_stats.hours as h values
    (p_location,bucket,set_bit(0::bit(60),minute_index,1),admitted,baro,geom)
  on conflict(location,hour) do update set minutes=h.minutes|excluded.minutes,
    encounters=h.encounters+excluded.encounters,barometric=least(h.barometric,excluded.barometric),
    geometric=least(h.geometric,excluded.geometric);

  if site.horizontal_record and closest is not null then
    insert into aero_stats.horizontal_records as r values (p_location,closest_hour,closest)
    on conflict(location) do update set km=excluded.km,observed_hour=excluded.observed_hour
      where excluded.km<r.km;
  end if;
  update aero_stats.locations set started_at=coalesce(started_at,p_snapshot),
    last_snapshot=p_snapshot where id=p_location;
  return admitted;
end $$;

create function public.aero_stats_read(p_location uuid, p_capability text, p_days integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  site aero_stats.locations%rowtype;
  today date := (now() at time zone 'Europe/London')::date;
  month_start date := date_trunc('month',today)::date;
  first_day date := today-(least(90,greatest(1,coalesce(p_days,30)))-1);
  first_hour timestamptz := first_day::timestamp at time zone 'Europe/London';
begin
  select * into site from aero_stats.locations
    where id=p_location and reader=sha256(convert_to(p_capability,'UTF8'));
  if not found then raise exception 'stats capability required' using errcode='42501'; end if;

  return (
    with daily as (
      select (hour at time zone 'Europe/London')::date as day,
        sum(encounters) as n,sum(bit_count(minutes)) as seen
      from aero_stats.hours where location=p_location and hour>=first_hour group by 1
    ), ranked as (
      select dimension,label,sum(encounters) as count
      from aero_stats.dimensions where location=p_location and day between first_day and today
      group by dimension,label
    ), ranking as (
      select *,row_number() over(partition by dimension order by count desc,label collate "C") as rank
      from ranked
    )
    select jsonb_build_object(
      'collecting',site.collecting,'startedAt',site.started_at,'lastSnapshot',site.last_snapshot,
      'total',(select coalesce(sum(encounters),0) from aero_stats.hours where location=p_location),
      'today',(select sum(encounters) from aero_stats.hours where location=p_location and hour>=today::timestamp at time zone 'Europe/London'),
      'month',(select sum(encounters) from aero_stats.hours where location=p_location and hour>=month_start::timestamp at time zone 'Europe/London'),
      'barometric',(select min(barometric) from aero_stats.hours where location=p_location),
      'geometric',(select min(geometric) from aero_stats.hours where location=p_location),
      'closestEnabled',site.horizontal_record,
      'closest',(select jsonb_build_object('hour',observed_hour,'km',km)
        from aero_stats.horizontal_records where location=p_location and site.horizontal_record),
      'daily',(select jsonb_agg(jsonb_build_object('day',d.day,'count',s.n,'sampledMinutes',s.seen,
        'minutes',extract(epoch from ((d.day+1)::timestamp at time zone 'Europe/London')-
          (d.day::timestamp at time zone 'Europe/London'))/60) order by d.day)
        from (select first_day+i as day from generate_series(0,today-first_day) i) d left join daily s using(day)),
      'hours',(select jsonb_agg(jsonb_build_object('hour',slot,'count',n,'sampledMinutes',seen)
          order by slot) from generate_series(0,23) slot left join (
        select extract(hour from hour at time zone 'Europe/London')::integer as slot,
          sum(encounters) as n,sum(bit_count(minutes)) as seen
        from aero_stats.hours where location=p_location and hour>=first_hour group by 1
      ) h using(slot)),
      'diversity',jsonb_build_object(
        'type',(select count(*) from ranked where dimension='type' and label<>'Unknown'),
        'operator',(select count(*) from ranked where dimension='operator' and label<>'Unknown')),
      'rankings',(select coalesce(jsonb_object_agg(dimension,items),'{}'::jsonb) from (
        select dimension,jsonb_agg(jsonb_build_object('label',label,'count',count) order by rank) as items
        from ranking where rank<=20 or dimension='artwork' or label='Unknown' group by dimension
      ) r)
    )
  );
end $$;

revoke all on function public.aero_stats_ingest(uuid,text,timestamptz,jsonb) from public,authenticated;
revoke all on function public.aero_stats_read(uuid,text,integer) from public,authenticated;
grant execute on function public.aero_stats_ingest(uuid,text,timestamptz,jsonb) to anon;
grant execute on function public.aero_stats_read(uuid,text,integer) to anon;
commit;
