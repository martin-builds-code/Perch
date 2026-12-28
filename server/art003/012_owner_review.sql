-- Owner-only evidence. Keep one sample per demand and per published revision.
create table art003.sightings (
  visual_type text not null, brand text not null, aircraft_hash bytea not null,
  observed_at timestamptz not null, evidence jsonb not null check (octet_length(evidence::text)<=768),
  primary key(visual_type,brand)
);
create index artwork_sightings_expiry on art003.sightings(observed_at);
create table art003.reviews (
  id text not null, revision integer not null,
  status text not null default 'pending' check (status in ('pending','accepted','rejected','corrected')),
  published_at timestamptz not null default clock_timestamp(),
  reviewed_at timestamptz,
  observed_at timestamptz, evidence jsonb check (octet_length(evidence::text)<=768),
  primary key(id,revision), foreign key(id,revision) references art003.assets
);
create index artwork_reviews_pending on art003.reviews(published_at) where status='pending';
create index artwork_reviews_evidence_expiry on art003.reviews(observed_at) where evidence is not null;
create table art003.feedback (
  visual_type text not null, brand text not null, category text, note text,
  primary key(visual_type,brand),
  check(category in ('spelling','wrong-livery','wrong-aircraft','quality','other')),
  check(char_length(note)<=160)
);
-- Only the specific repeated sighting is suppressed. Fresh independent aircraft
-- can create new demand for the former slot, without learning a new airline rule.
create table art003.request_corrections (
  visual_type text not null, brand text not null, aircraft_hash bytea,
  corrected_at timestamptz not null default clock_timestamp(),
  reopened boolean not null default false,
  primary key(visual_type,brand)
);
alter table art003.sightings enable row level security;
alter table art003.reviews enable row level security;
alter table art003.feedback enable row level security;
alter table art003.request_corrections enable row level security;

-- The approved bundled catalogue and the two explicitly accepted one-off
-- revisions can serve as fallbacks. Generated receipts without a decision stay pending.
with candidates as (
  select a.id,a.revision,
    (a.id,a.revision) in (('a35k-neutral',1),('a35k-vir',2)) or
    (a.provenance='ART-001 v1.2 approved / v1.3 placement' and a.asset->>'src' like '/aircraft/%') as approved,
    exists(select 1 from art003.audit d where d.target=a.id||'/r'||a.revision and d.action in ('reject','disable')) as withdrawn
  from art003.assets a where
    (a.provenance='ART-001 v1.2 approved / v1.3 placement' and a.asset->>'src' like '/aircraft/%') or
    exists(select 1 from art003.uploads u where (u.asset_id,u.revision)=(a.id,a.revision) and u.state='published')
)
insert into art003.reviews(id,revision,status)
select id,revision,case when withdrawn then 'rejected' when approved then 'accepted' else 'pending' end from candidates;

create function art003.review_after_publish() returns trigger language plpgsql set search_path='' as $$
begin
  if new.state='published' and old.state<>'published' then
    insert into art003.reviews(id,revision,observed_at,evidence)
    select new.asset_id,new.revision,s.observed_at,s.evidence from art003.claims c
    left join art003.sightings s on (s.visual_type,s.brand)=(c.visual_type,c.brand)
      and s.observed_at>=now()-interval '30 days' where c.id=new.claim;
    delete from art003.feedback f using art003.assets a where (a.id,a.revision)=(new.asset_id,new.revision)
      and (a.type_code,a.brand)=(f.visual_type,f.brand);
  end if;
  return new;
end;
$$;
create trigger artwork_pending_review after update of state on art003.uploads
for each row execute function art003.review_after_publish();

create function art003.review_items() returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(q) order by q.active desc,q.published_at,q.id,q.revision),'[]'::jsonb)
  from (select a.*,r.published_at,case when r.observed_at>=now()-interval '30 days' then r.evidence end as sighting
    from art003.reviews r join art003.assets a using(id,revision) where r.status='pending'
    order by a.active desc,r.published_at,a.id,a.revision limit 64) q;
$$;

create function art003.owner_review(operation text,data jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare
  entry art003.assets%rowtype;
  fallback art003.assets%rowtype;
  source art003.groups%rowtype;
  next_type text := data->>'nextType';
  next_brand text := data->>'nextBrand';
  t text := data->>'type';
  b text := data->>'brand';
  category text := data->>'category';
  note text := nullif(trim(data->>'reason'),'');
  correcting boolean := operation='correct-identity';
  ts timestamptz := clock_timestamp();
begin
  perform pg_advisory_xact_lock(73003003);
  if category is not null and category not in ('spelling','wrong-livery','wrong-aircraft','quality','other') or length(note)>160
    then return '{"error":"invalid-feedback"}'; end if;
  if data ? 'id' then
    select * into entry from art003.assets where id=data->>'id' and revision=(data->>'revision')::int;
    if not found or not exists(select 1 from art003.reviews r where (r.id,r.revision)=(entry.id,entry.revision) and r.status='pending') then
      return '{"error":"revision-conflict"}'; end if;
    t:=entry.type_code; b:=entry.brand;
  elsif not correcting then return '{"error":"revision-conflict"}'; end if;
  if operation='approve' then
    update art003.reviews set status='accepted',reviewed_at=ts where (id,revision)=(entry.id,entry.revision);
  else
    if correcting then
      next_type:=coalesce((select a.visual_type from art003.aliases a where a.type_code=next_type),next_type);
      if coalesce(next_type,'') !~ '^[A-Z][A-Z0-9]{1,3}$' or coalesce(next_brand,'') !~ '^([A-Z]{3}|NWAA|NEUTRAL|AIRBUS)$'
        or (next_type,next_brand)=(t,b) or exists(select 1 from art003.demand_redirects d where (d.visual_type,d.brand)=(next_type,next_brand))
        then return '{"error":"invalid-correction"}'; end if;
      select * into source from art003.groups g where (g.visual_type,g.brand)=(t,b) for update;
      if not found and entry.id is null then return '{"error":"group-missing"}'; end if;
      if entry.id is null and cardinality(art003.pending(t,b))=0 then return '{"error":"group-missing"}'; end if;
      insert into art003.request_corrections as c(visual_type,brand,aircraft_hash,corrected_at)
      values(t,b,(select s.aircraft_hash from art003.sightings s where (s.visual_type,s.brand)=(t,b)
        and s.observed_at>=ts-interval '30 days'),ts)
      on conflict(visual_type,brand) do update set aircraft_hash=excluded.aircraft_hash,corrected_at=excluded.corrected_at,reopened=false;
      insert into art003.groups as g(visual_type,brand,encounters,first_seen,last_seen,override_reason)
      values(next_type,next_brand,coalesce(source.encounters,0),coalesce(source.first_seen,ts),coalesce(source.last_seen,ts),source.override_reason)
      on conflict(visual_type,brand) do update set encounters=greatest(g.encounters,excluded.encounters),
        first_seen=least(g.first_seen,excluded.first_seen),last_seen=greatest(g.last_seen,excluded.last_seen),
        override_reason=coalesce(g.override_reason,excluded.override_reason);
      insert into art003.sightings as s
        select next_type,next_brand,a.aircraft_hash,a.observed_at,a.evidence from art003.sightings a
        where (a.visual_type,a.brand)=(t,b) and a.observed_at>=ts-interval '30 days'
        on conflict(visual_type,brand) do update set aircraft_hash=excluded.aircraft_hash,
          observed_at=excluded.observed_at,evidence=excluded.evidence where s.observed_at<excluded.observed_at;
      insert into art003.audit(action,target,reason) values('correct identity',t||'/'||b||' → '||next_type||'/'||next_brand,
        concat_ws(' ',coalesce(note,'Owner corrected individual request.'),'Original encounters:',coalesce(source.encounters,0)));
      update art003.groups g set encounters=0,override_reason=null,replacement_id=null,replacement_revision=null
        where (g.visual_type,g.brand)=(t,b);
    else
      next_type:=t; next_brand:=b;
    end if;

    if entry.id is not null then
      update art003.reviews set status=case when correcting then 'corrected' else 'rejected' end,reviewed_at=ts
        where (id,revision)=(entry.id,entry.revision);
      if entry.active then
        update art003.assets set active=false where (id,revision)=(entry.id,entry.revision);
        select a.* into fallback from art003.assets a join art003.reviews r using(id,revision)
          where (a.type_code,a.brand)=(t,b) and a.revision<entry.revision and r.status='accepted'
          order by a.revision desc limit 1;
        if found then update art003.assets set active=true where (id,revision)=(fallback.id,fallback.revision); end if;
      end if;
    end if;
    if not correcting and (entry.active or not exists(select 1 from art003.assets a where (a.type_code,a.brand)=(t,b) and a.active)) then
      insert into art003.groups as g(visual_type,brand,encounters,first_seen,last_seen,replacement_id,replacement_revision)
      values(t,b,0,ts,ts,fallback.id,fallback.revision)
      on conflict(visual_type,brand) do update set replacement_id=excluded.replacement_id,
        replacement_revision=excluded.replacement_revision,retry_after=null;
    end if;
    if category is not null or note is not null then
      insert into art003.feedback values(next_type,next_brand,category,note)
      on conflict(visual_type,brand) do update set category=excluded.category,note=excluded.note;
    end if;
    update art003.claims c set status='released',reason='Superseded by an owner review'
      where c.visual_type=t and c.status='claimed' and (c.brand=b or b='NEUTRAL');
  end if;
  if entry.id is not null then
    insert into art003.audit(action,target,reason) values(operation,entry.id||'/r'||entry.revision,
      coalesce(nullif(concat_ws(' · ',category,note),''),'Owner review.'));
  end if;
  return '{"ok":true}';
end;
$$;

-- Existing producer endpoint and input fields remain compatible. In particular,
-- old producers without evidence cannot reopen a corrected individual request.
alter function public.art003_record(text,jsonb) rename to art003_record_counts;
revoke all on function public.art003_record_counts(text,jsonb) from public,anon,authenticated;
create function public.art003_record(capability text,batch jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare filtered jsonb;
begin
  if capability is null or capability !~ '^[a-f0-9]{64}$' or not exists
    (select 1 from art003.control where digest=sha256(convert_to(capability,'UTF8')))
    then raise exception 'ART003 capability required' using errcode='42501'; end if;
  if jsonb_typeof(batch) is distinct from 'array' or jsonb_array_length(batch)>256 or octet_length(batch::text)>40000
    then raise exception 'invalid batch'; end if;
  perform pg_advisory_xact_lock(73003003);
  delete from art003.sightings s where (s.visual_type,s.brand) in
    (select visual_type,brand from art003.sightings where observed_at<now()-interval '30 days' limit 128);
  update art003.reviews r set evidence=null,observed_at=null where (r.id,r.revision) in
    (select id,revision from art003.reviews where evidence is not null and observed_at<now()-interval '30 days' limit 128);
  update art003.request_corrections set aircraft_hash=null where corrected_at<now()-interval '30 days' and aircraft_hash is not null;
  with parsed as materialized (
    select x.t,x.b,sha256(convert_to(capability||x.h,'UTF8')) as hash,x.evidence,
      case when pg_input_is_valid(x.evidence->>'at','timestamptz') then (x.evidence->>'at')::timestamptz end observed_at
    from jsonb_to_recordset(batch) x(t text,b text,h text,evidence jsonb)
    where x.t ~ '^[A-Z][A-Z0-9]{1,3}$' and x.b ~ '^([A-Z]{3}|NWAA|NEUTRAL|AIRBUS)$' and x.h ~ '^[0-9a-f]{6}$'
  ), valid as (
    select * from parsed where observed_at between now()-interval '3 minutes' and now()+interval '2 seconds'
      and octet_length(evidence::text)<=768 and evidence->>'type' ~ '^[A-Z][A-Z0-9]{1,3}$'
  ), reopen as (
    update art003.request_corrections c set reopened=true where not c.reopened and exists(select 1 from valid x where (x.t,x.b)=(c.visual_type,c.brand)
      and x.observed_at>c.corrected_at and x.hash is distinct from c.aircraft_hash)
    returning c.visual_type,c.brand,c.aircraft_hash
  ), best as (
    select distinct on (t,b) v.* from valid v where cardinality(public.art003_missing(t,b))>0 and
      (not exists(select 1 from art003.request_corrections c where (c.visual_type,c.brand)=(v.t,v.b) and (not c.reopened or c.aircraft_hash=v.hash)) or
       exists(select 1 from reopen c where (c.visual_type,c.brand)=(v.t,v.b) and c.aircraft_hash is distinct from v.hash))
    order by t,b,observed_at desc,hash
  )
  insert into art003.sightings as s
    select t,b,hash,observed_at,jsonb_build_object('at',observed_at,'callsign',left(evidence->>'callsign',8),
      'type',evidence->>'type','model',left(evidence->>'model',80),'identifier',left(evidence->>'identifier',24),
      'operator',left(evidence->>'operator',80),'basis',left(evidence->>'basis',32)) from best
  on conflict(visual_type,brand) do update set aircraft_hash=excluded.aircraft_hash,
    observed_at=excluded.observed_at,evidence=excluded.evidence where s.observed_at<excluded.observed_at;
  select coalesce(jsonb_agg(x),'[]'::jsonb) into filtered from jsonb_to_recordset(batch) x(t text,b text,h text)
    where not exists(select 1 from art003.request_corrections c where (c.visual_type,c.brand)=(x.t,x.b)
      and (not c.reopened or c.aircraft_hash=sha256(convert_to(capability||x.h,'UTF8'))));
  return public.art003_record_counts(capability,filtered);
end;
$$;
revoke all on function public.art003_record(text,jsonb) from public,anon,authenticated;
grant execute on function public.art003_record(text,jsonb) to anon;

do $$
declare
  manage_sql text := pg_get_functiondef('public.art003_manage(text,text,jsonb)'::regprocedure);
  pending_sql text := pg_get_functiondef('art003.pending(text,text)'::regprocedure);
  dashboard_marker text := '''assetCount'',(select count(*) from art003.assets),';
  inspect_marker text := '''remaining'',art003.pending(lease.visual_type,lease.brand),';
  dispatch_marker text := 'if operation=''dashboard'' then';
begin
  if position(dashboard_marker in manage_sql)=0 or position(inspect_marker in manage_sql)=0
    or position(dispatch_marker in manage_sql)=0 or position('select case when exists' in pending_sql)=0
    then raise exception 'Unexpected owner review baseline'; end if;
  execute replace(pending_sql,'select case when exists','select case when exists(
    select 1 from art003.request_corrections c where (c.visual_type,c.brand)=(t,b) and not c.reopened) then array[]::text[] when exists');
  execute replace(replace(replace(manage_sql,dispatch_marker,$dispatch$
    if operation in ('approve','review-reject','correct-identity') then return art003.owner_review(operation,data);
    elsif operation='dashboard' then$dispatch$),dashboard_marker,dashboard_marker||$dashboard$
      'reviews',art003.review_items(),
      'sightings',coalesce((select jsonb_object_agg(s.visual_type||'/'||s.brand,s.evidence)
        from art003.sightings s where s.observed_at>=now()-interval '30 days' and
        exists(select 1 from jsonb_to_recordset(art003.queue(50,false)) as q(visual_type text,brand text)
          where (q.visual_type,q.brand)=(s.visual_type,s.brand))),'{}'::jsonb),$dashboard$),
    inspect_marker,inspect_marker||$inspect$
      'feedback',coalesce((select jsonb_object_agg(f.brand,jsonb_build_object('category',f.category,'note',f.note))
        from art003.feedback f where lease.visual_type=f.visual_type and f.brand=any(lease.requested)),'{}'::jsonb),$inspect$);
end;
$$;
revoke all on function art003.review_after_publish(),art003.review_items(),art003.owner_review(text,jsonb) from public,anon,authenticated;
