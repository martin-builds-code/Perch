-- Isolated ART-003 Preview only. No credentials or live capture are enabled here.
alter table art003.groups drop constraint groups_encounters_check;
alter table art003.groups add check (encounters >= 0);
alter table art003.groups add column override_reason text
  check (char_length(override_reason) between 1 and 240);

alter table art003.groups add column replacement_id text, add column replacement_revision integer,
  add foreign key (replacement_id,replacement_revision) references art003.assets(id,revision),
  add check ((replacement_id is null) = (replacement_revision is null));

create unique index assets_slot_revision on art003.assets(type_code,brand,revision);

create table art003.gateway (
  singleton boolean primary key default true check (singleton),
  digest bytea not null check (octet_length(digest)=32)
);
create table art003.audit (
  event_id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  action text not null,
  target text not null,
  reason text not null
);
create table art003.claims (
  id uuid primary key,
  run_id uuid not null,
  visual_type text not null,
  brand text not null,
  requested text[] not null,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  started_at timestamptz,
  status text not null default 'claimed' check (status in ('claimed','complete','released','failed','expired')),
  reason text,
  foreign key (visual_type,brand) references art003.groups
);
create index claims_group on art003.claims (visual_type, brand) where status='claimed';
create index claims_run on art003.claims (run_id);
-- Paired delivery variants and active metadata commit in the same transaction.
-- Legacy assets remain in their original bundle or storage paths.
create table art003.files (
  id text not null,
  revision integer not null,
  claim uuid not null references art003.claims(id),
  png bytea not null check (octet_length(png) between 1 and 1048576),
  webp bytea not null check (octet_length(webp) between 1 and 1048576),
  primary key (id, revision),
  foreign key (id, revision) references art003.assets
);
alter table art003.gateway enable row level security;
alter table art003.audit enable row level security;
alter table art003.claims enable row level security;
alter table art003.files enable row level security;

create function art003.pending(t text, b text) returns text[]
language sql stable set search_path = '' as $$
  select case when exists(select 1 from art003.groups g join art003.assets a
    on (g.replacement_id,g.replacement_revision)=(a.id,a.revision)
    where g.visual_type=t and g.brand=b and a.active)
    then case when b<>'NEUTRAL' and not exists(select 1 from art003.assets
      where type_code=t and brand='NEUTRAL' and active) then array['NEUTRAL',b] else array[b] end
    else public.art003_missing(t,b) end;
$$;

create function art003.queue(n integer, eligible_only boolean) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(q) order by override_reason is null,
    encounters desc,first_seen,visual_type,brand),'[]'::jsonb)
  from (
    select g.*, m.missing, (select jsonb_object_agg(slot,1+coalesce(
      (select max(a.revision) from art003.assets a where a.type_code=g.visual_type and a.brand=slot),0))
      from unnest(m.missing) slot) as next_revisions, exists(select 1 from art003.claims c where
      c.visual_type=g.visual_type and c.brand=g.brand and c.status='claimed' and c.expires_at>now()) as leased
    from art003.groups g
    cross join lateral (select art003.pending(g.visual_type,g.brand) missing) m
    where cardinality(m.missing)>0 and (not eligible_only or
      ((g.retry_after is null or g.retry_after<=now()) and not exists
        (select 1 from art003.claims c where c.visual_type=g.visual_type and c.brand=g.brand and
         c.status='claimed' and c.expires_at>now())))
    order by g.override_reason is null, encounters desc, first_seen, visual_type, brand limit n
  ) q;
$$;

-- Only the Vercel bridge possesses this credential. Owner and publisher
-- authentication and upload decoding happen there, never in the browser.
create function public.art003_manage(capability text, operation text, data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t text := data->>'type';
  b text := data->>'brand';
  why text := trim(data->>'reason');
  current_asset art003.assets%rowtype;
  claim art003.claims%rowtype;
  receipt art003.files%rowtype;
  missing text[];
  png_data bytea;
  webp_data bytea;
  v integer;
  key text;
  timestamp_now timestamptz;
begin
  if capability is null or capability !~ '^[a-f0-9]{64}$' or not exists
    (select 1 from art003.gateway where digest=sha256(convert_to(capability,'UTF8'))) then
    raise exception 'artwork gateway required' using errcode='42501';
  end if;
  if operation='dashboard' then
    return jsonb_build_object(
      'assets', coalesce((select jsonb_agg(to_jsonb(a) order by a.active desc,a.id,a.revision desc)
        from (select * from art003.assets order by active desc,id,revision desc limit 256) a),'[]'::jsonb),
      'aliases', coalesce((select jsonb_agg(to_jsonb(a) order by a.type_code) from art003.aliases a),'[]'::jsonb),
      'queue', art003.queue(50,false),
      'audit', coalesce((select jsonb_agg(to_jsonb(a) order by a.event_id desc) from
        (select * from art003.audit order by event_id desc limit 50) a),'[]'::jsonb),
      'history', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at desc) from
        (select * from art003.claims where started_at is not null order by created_at desc limit 50) a),'[]'::jsonb));
  elsif operation='queue' then
    return art003.queue(50,true);
  elsif operation='image' then
    select case when right(data->>'file',4)='.png' then encode(f.png,'base64') else encode(f.webp,'base64') end
    into key from art003.files f join art003.assets a using(id,revision)
    where data->>'file' in (a.asset->>'src',a.asset->>'webp');
    return coalesce(to_jsonb(key),'null'::jsonb);
  end if;

  -- A short transaction lock serializes metadata commits, never HTTP uploads
  -- or image decoding. Lease time is read after acquiring the lock.
  perform pg_advisory_xact_lock(73003003);
  timestamp_now := clock_timestamp();
  if operation in ('disable','reject','replace') then
    if why is null or length(why) not between 1 and 240 then raise exception 'reason required'; end if;
    select * into current_asset from art003.assets where id=data->>'id' and
      revision=(data->>'revision')::integer and active;
    if not found then return '{"error":"revision-conflict"}'; end if;
    if operation='replace' and current_asset.type_code !~ '^[A-Z][A-Z0-9]{1,3}$'
      then return '{"error":"unsupported-replacement"}'; end if;
    if operation<>'replace' then
      update art003.assets set active=false where id=current_asset.id and revision=current_asset.revision;
    end if;
    if current_asset.type_code ~ '^[A-Z][A-Z0-9]{1,3}$' then
      insert into art003.groups(visual_type,brand,encounters,first_seen,last_seen,replacement_id,replacement_revision)
        values(current_asset.type_code,current_asset.brand,0,timestamp_now,timestamp_now,
          case when operation='replace' then current_asset.id end,
          case when operation='replace' then current_asset.revision end)
        on conflict (visual_type,brand) do update set retry_after=null,replacement_id=excluded.replacement_id,
          replacement_revision=excluded.replacement_revision;
    end if;
    update art003.claims set status='released',reason='Superseded by an owner catalogue decision'
      where visual_type=current_asset.type_code and status='claimed'
      and (brand=current_asset.brand or current_asset.brand='NEUTRAL');
    insert into art003.audit(action,target,reason)
      values(operation,current_asset.id || '/r' || current_asset.revision,why);
  elsif operation='priority' then
    if why is null or length(why) not between 1 and 240 then raise exception 'reason required'; end if;
    update art003.groups set override_reason=case when data->>'enabled'='true' then why else null end
      where visual_type=t and brand=b;
    if not found then return '{"error":"group-missing"}'; end if;
    insert into art003.audit(action,target,reason)
      values(case when data->>'enabled'='true' then 'raise priority' else 'restore frequency order' end,t||'/'||b,why);
  elsif operation='alias' then
    key := data->>'family';
    if why is null or length(why) not between 1 and 240 or coalesce(t,'') !~ '^[A-Z][A-Z0-9]{1,3}$'
      then raise exception 'invalid alias'; end if;
    if key is null then
      delete from art003.aliases where type_code=t;
    else
      if key=t or not exists(select 1 from art003.assets where type_code=key and active)
        or exists(select 1 from art003.aliases where type_code=key or visual_type=t)
        or exists(select 1 from art003.groups where visual_type=t)
        or exists(select 1 from art003.assets where type_code=t)
        or (select count(*) from art003.aliases)>=128 and not exists(select 1 from art003.aliases where type_code=t)
        then return '{"error":"incompatible-alias"}'; end if;
      insert into art003.aliases values(t,key,why) on conflict(type_code)
        do update set visual_type=excluded.visual_type,reason=excluded.reason;
    end if;
    insert into art003.audit(action,target,reason) values('alias',t||' → '||coalesce(key,'removed'),why);
  elsif operation='claim' then
    update art003.claims set status='expired' where status='claimed' and expires_at<=timestamp_now;
    select * into claim from art003.claims where id=(data->>'claim')::uuid;
    if found then
      if claim.run_id<>(data->>'run')::uuid or claim.visual_type<>t or claim.brand<>b
        then return '{"error":"claim-conflict"}'; end if;
      return to_jsonb(claim);
    end if;
    select art003.pending(t,b) into missing from art003.groups g where
      g.visual_type=t and g.brand=b and (g.retry_after is null or g.retry_after<=timestamp_now);
    if coalesce(cardinality(missing),0)=0 or exists(select 1 from art003.claims c where
      c.visual_type=t and c.brand=b and c.status='claimed') then
      return '{"error":"group-unavailable"}';
    end if;
    if (select count(*) from art003.claims where run_id=(data->>'run')::uuid)>=5 then
      return '{"error":"run-limit"}';
    end if;
    insert into art003.claims(id,run_id,visual_type,brand,requested,expires_at)
      values((data->>'claim')::uuid,(data->>'run')::uuid,t,b,missing,timestamp_now+interval '15 minutes')
      returning * into claim;
    return to_jsonb(claim);
  elsif operation in ('start','release','fail','publish') then
    select * into claim from art003.claims where id=(data->>'claim')::uuid;
    if not found then return '{"error":"claim-missing"}'; end if;
    if operation='publish' then
      v := (data->>'revision')::integer;
      key := lower(t||'-'||b);
      if t is distinct from claim.visual_type or b is null or not b=any(claim.requested)
        then return '{"error":"claim-scope"}'; end if;
      png_data := decode(data->>'png','base64');
      webp_data := decode(data->>'webp','base64');
      select f.* into receipt from art003.files f join art003.assets a using(id,revision)
        where a.type_code=t and a.brand=b and f.revision=v;
      if found and receipt.claim=claim.id then
        key := receipt.id;
        if receipt.png=png_data and receipt.webp=webp_data and
          exists(select 1 from art003.assets a where a.id=key and a.revision=v
            and a.manufacturer=data->>'manufacturer' and a.model=data->>'model'
            and a.provenance=data->>'provenance' and a.asset=data->'asset') then
          return jsonb_build_object('ok',true,'id',key,'revision',v,'duplicate',true);
        end if;
        return '{"error":"revision-conflict"}';
      end if;
    elsif (operation='fail' and claim.status='failed') or (operation='release' and claim.status='released') then
      if claim.reason=why then return to_jsonb(claim); end if;
      return '{"error":"claim-conflict"}';
    end if;
    if claim.status<>'claimed' or claim.expires_at<=timestamp_now then return '{"error":"lease-ended"}'; end if;
    if operation='start' then
      update art003.claims set started_at=coalesce(started_at,timestamp_now) where id=claim.id returning * into claim;
      return to_jsonb(claim);
    elsif operation in ('fail','release') then
      if why is null or length(why) not between 1 and 240 then raise exception 'reason required'; end if;
      update art003.claims set status=case when operation='fail' then 'failed' else 'released' end,
        reason=why where id=claim.id returning * into claim;
      if operation='fail' then
        update art003.groups set failure_count=failure_count+1,retry_after=timestamp_now+interval '1 hour'
          where visual_type=claim.visual_type and brand=claim.brand;
      end if;
      return to_jsonb(claim);
    end if;
    if claim.started_at is null then return '{"error":"claim-not-started"}'; end if;
    if not b=any(art003.pending(t,claim.brand)) then return '{"error":"dependency-satisfied"}'; end if;
    -- A branded file can only publish once neutral art for this group exists.
    if b<>'NEUTRAL' and 'NEUTRAL'=any(art003.pending(t,claim.brand)) then
      return '{"error":"neutral-required"}';
    end if;
    if v is null or v not between 1 and 999999999 or v<>1+coalesce((select max(revision) from art003.assets
       where type_code=t and brand=b),0) then return '{"error":"revision-conflict"}'; end if;
    select * into current_asset from art003.assets where type_code=t and brand=b and active;
    if found and not exists(select 1 from art003.groups g where g.visual_type=t and g.brand=b
      and (g.replacement_id,g.replacement_revision)=(current_asset.id,current_asset.revision)) then
      return '{"error":"revision-conflict"}';
    end if;
    if current_asset.id is not null then key := current_asset.id; end if;
    if octet_length(png_data)>1048576 or octet_length(webp_data)>1048576 or
      (select coalesce(sum(octet_length(png)+octet_length(webp)),0) from art003.files)
        +octet_length(png_data)+octet_length(webp_data)>41943040 or
      (current_asset.id is null and (select count(*) from art003.assets where active)>=128)
      then return '{"error":"artwork-capacity"}'; end if;
    if encode(sha256(png_data),'hex') is distinct from data->>'pngSha256' or
       encode(sha256(webp_data),'hex') is distinct from data->>'webpSha256'
       then return '{"error":"checksum-conflict"}'; end if;
    update art003.assets set active=false where id=current_asset.id and revision=current_asset.revision;
    insert into art003.assets values(key,v,t,b,data->>'manufacturer',data->>'model',true,data->>'provenance',data->'asset');
    insert into art003.files values(key,v,claim.id,png_data,webp_data);
    insert into art003.audit(action,target,reason) values('publish',key||'/r'||v,data->>'provenance');
    update art003.groups g set replacement_id=null,replacement_revision=null where g.visual_type=t and g.brand=b;
    update art003.claims c set status='complete' where c.status='claimed' and c.visual_type=t
      and cardinality(art003.pending(c.visual_type,c.brand))=0;
    update art003.groups g set retry_after=null where g.visual_type=t
      and cardinality(art003.pending(g.visual_type,g.brand))=0;
    return jsonb_build_object('ok',true,'id',key,'revision',v,'duplicate',false);
  else
    return '{"error":"unsupported-operation"}';
  end if;
  return '{"ok":true}';
end;
$$;

revoke all on function public.art003_manage(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.art003_manage(text,text,jsonb) to anon;
