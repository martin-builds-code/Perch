-- Run transactionally after 010. Rehearse on synthetic data before release.
create table art003.demand_redirects (
  visual_type text not null,
  brand text not null,
  corrected_type text not null,
  corrected_brand text not null,
  original jsonb not null,
  primary key(visual_type,brand),
  foreign key(visual_type,brand) references art003.groups,
  foreign key(corrected_type,corrected_brand) references art003.groups,
  check ((visual_type,brand)<>(corrected_type,corrected_brand))
);
alter table art003.demand_redirects enable row level security;

-- Preserve source rows and claim history. Old counters have no complete event
-- history, so the larger total is the defensible lower bound on their union.
create function art003.redirect_demand(t text,b text,new_type text,new_brand text,why text)
returns void language plpgsql set search_path='' as $$
declare original art003.groups%rowtype;
begin
  perform pg_advisory_xact_lock(73003003);
  if (t,b)=(new_type,new_brand) then return; end if;
  select * into original from art003.groups g where (g.visual_type,g.brand)=(t,b) for update;
  if not found or exists(select 1 from art003.demand_redirects d where (d.visual_type,d.brand)=(t,b)) then return; end if;
  insert into art003.groups as g(visual_type,brand,encounters,first_seen,last_seen,override_reason,failure_count,retry_after)
  values(new_type,new_brand,original.encounters,original.first_seen,original.last_seen,original.override_reason,original.failure_count,original.retry_after)
  on conflict(visual_type,brand) do update set encounters=greatest(g.encounters,excluded.encounters),
    first_seen=least(g.first_seen,excluded.first_seen),last_seen=greatest(g.last_seen,excluded.last_seen),
    override_reason=coalesce(g.override_reason,excluded.override_reason),
    failure_count=greatest(g.failure_count,excluded.failure_count),retry_after=greatest(g.retry_after,excluded.retry_after);
  insert into art003.demand_redirects values(t,b,new_type,new_brand,to_jsonb(original));
  insert into art003.audit(action,target,reason) values('correct demand',t||'/'||b||' → '||new_type||'/'||new_brand,why);
  if t<>new_type and b=new_brand then
    insert into art003.encounters as e (visual_type,brand,aircraft_hash,counted_at)
    select new_type,new_brand,aircraft_hash,counted_at from art003.encounters
    where (visual_type,brand)=(t,b)
    on conflict(visual_type,brand,aircraft_hash) do update set counted_at=greatest(e.counted_at,excluded.counted_at);
  end if;
  update art003.claims set status='released',reason='Superseded by an owner demand correction'
    where status='claimed' and (visual_type,brand) in ((t,b),(new_type,new_brand));
end;
$$;
revoke all on function art003.redirect_demand(text,text,text,text,text) from public, anon, authenticated;

insert into art003.aliases values
 ('B788','B789','Representative passenger Dreamliner family approved for this illustration style.'),
 ('B78X','B789','Representative passenger Dreamliner family approved for this illustration style.')
on conflict(type_code) do nothing;

select art003.redirect_demand('A320','RYR','A320','LDA',
  'Owner-confirmed Lauda Europe operation supports correcting the existing unresolved A320 request.')
where exists(select 1 from art003.groups where visual_type='A320' and brand='RYR' and
  cardinality(public.art003_missing(visual_type,brand))>0 and replacement_id is null);
select art003.redirect_demand(g.visual_type,g.brand,a.visual_type,g.brand,'Approved passenger Dreamliner family consolidation.')
from art003.groups g join art003.aliases a on a.type_code=g.visual_type
where g.visual_type in ('B788','B78X') and a.visual_type='B789' and g.replacement_id is null;

create or replace function public.art003_missing(t text,b text) returns text[]
language sql stable set search_path='' as $$
  with family as (
    select coalesce((select visual_type from art003.aliases where type_code=t),t) as canonical
  ), compatible as (
    select a.brand from art003.assets a cross join family f where a.active and
      (a.type_code in (t,f.canonical) or exists(select 1 from art003.aliases x
        where x.type_code=a.type_code and x.visual_type=f.canonical))
  )
  select case when exists(select 1 from art003.demand_redirects d where (d.visual_type,d.brand)=(t,b)) then array[]::text[]
    when exists(select 1 from compatible where brand=b) then array[]::text[]
    when b='NEUTRAL' or exists(select 1 from compatible where brand='NEUTRAL') then array[b]
    else array['NEUTRAL',b] end;
$$;

-- An unresolved branded request carries its own neutral dependency. Keep
-- independent neutral history but hide its redundant queue entry while an
-- eligible branded group can supply the neutral, without blocking a live claim.
create function art003.queue_missing(t text,b text) returns text[]
language sql stable set search_path='' as $$
  select case when b='NEUTRAL' and exists (
    select 1 from art003.groups g where g.visual_type=t and g.brand<>'NEUTRAL'
      and (g.retry_after is null or g.retry_after<=now()) and 'NEUTRAL'=any(art003.pending(t,g.brand))
    ) then array[]::text[] else art003.pending(t,b) end;
$$;
revoke all on function art003.queue_missing(text,text) from public, anon, authenticated;

do $$
declare
  queue_sql text := pg_get_functiondef('art003.queue(integer,boolean)'::regprocedure);
  manage_sql text := pg_get_functiondef('public.art003_manage(text,text,jsonb)'::regprocedure);
  check_claim text := 'c.visual_type=t and c.brand=b and c.status=''claimed'') then';
begin
  if position(check_claim in manage_sql)=0 or position('art003.pending(g.visual_type,g.brand) missing' in queue_sql)=0 then
    raise exception 'Unexpected artwork queue baseline';
  end if;
  execute replace(queue_sql,'art003.pending(g.visual_type,g.brand) missing','art003.queue_missing(g.visual_type,g.brand) missing');
  execute replace(replace(manage_sql,'select art003.pending(t,b) into missing','select art003.queue_missing(t,b) into missing'),check_claim,
    'c.visual_type=t and c.status=''claimed'' and (c.brand=b or (''NEUTRAL''=any(missing) and ''NEUTRAL''=any(c.requested)))) then');
end;
$$;
