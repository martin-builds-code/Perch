-- ART-003C isolated activation. Stop if older live byte revisions need copying.
do $$
begin
  if exists (select 1 from art003.files) then
    raise exception 'Copy and verify all retained bytea revisions before migrating';
  end if;
end;
$$;
alter table art003.assets drop constraint assets_brand_check,
  add check (brand ~ '^([A-Z]{3}|NWAA|NEUTRAL|AIRBUS)$');
alter table art003.groups drop constraint groups_brand_check,
  add check (brand ~ '^([A-Z]{3}|NWAA|NEUTRAL|AIRBUS)$');

create table art003.operator_aliases (
  type_code text not null check (type_code ~ '^[A-Z][A-Z0-9]{1,3}$'),
  kind text not null check (kind in ('exact','prefix')),
  identifier text not null check (
    (kind='exact' and identifier ~ '^[A-Z][A-Z0-9]{2,7}$') or
    (kind='prefix' and identifier ~ '^[A-Z]{3}$')),
  brand text not null check (brand ~ '^([A-Z]{3}|NWAA)$'),
  reason text not null check (char_length(reason) between 1 and 240),
  primary key (type_code,kind,identifier)
);
alter table art003.operator_aliases enable row level security;
insert into art003.operator_aliases values
  ('AT76','prefix','EAG','EAI','Owner approved Aer Lingus Regional artwork for an EAG ATR 72.'),
  ('EC35','prefix','UKP','UKP','Owner approved NPAS artwork for the compatible EC135/H135 family.'),
  ('EC35','exact','HLE75','NWAA','Owner verified this exact North West Air Ambulance flight identifier.'),
  ('EC35','exact','HELMED75','NWAA','Owner verified this exact North West Air Ambulance flight identifier.');

insert into art003.aliases values ('H135','EC35','Explicit H135 visual designation for the EC135/H135 family.')
on conflict (type_code) do nothing;

create table art003.catalogue_clock (
  singleton boolean primary key default true check (singleton),
  version bigint not null default 1
);
alter table art003.catalogue_clock enable row level security;
insert into art003.catalogue_clock default values;

create function art003.bump_catalogue() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update art003.catalogue_clock set version=version+1;
  return null;
end;
$$;
create trigger artwork_version after insert or update or delete on art003.assets
for each statement execute function art003.bump_catalogue();
create trigger family_version after insert or update or delete on art003.aliases
for each statement execute function art003.bump_catalogue();
create trigger operator_version after insert or update or delete on art003.operator_aliases
for each statement execute function art003.bump_catalogue();

create function public.art003_catalogue_v2(known bigint default 0) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when version=known then jsonb_build_object('version',version) else
    jsonb_build_object('version',version,
      'entries', coalesce((select jsonb_agg(to_jsonb(a) order by id) from
        (select id,revision,type_code,brand,manufacturer,model,provenance,asset
          from art003.assets where active order by id limit 513) a),'[]'::jsonb),
      'aliases', coalesce((select jsonb_object_agg(type_code,visual_type) from art003.aliases),'{}'::jsonb),
      'operatorAliases', coalesce((select jsonb_agg(to_jsonb(a) order by type_code,kind,identifier)
        from art003.operator_aliases a),'[]'::jsonb)) end
  from art003.catalogue_clock;
$$;
revoke execute on function public.art003_catalogue_v2(bigint) from public, anon, authenticated;
grant execute on function public.art003_catalogue_v2(bigint) to anon;

-- Widen the original batch validator for the single approved four-character
-- brand. The trusted snapshot, deduplication and retention logic stay intact.
do $$
declare definition text := pg_get_functiondef('public.art003_record(text,jsonb)'::regprocedure);
begin
  if position('[A-Z]{3}|NEUTRAL|AIRBUS' in definition)=0 then
    raise exception 'Unexpected encounter writer baseline';
  end if;
  execute replace(definition,'[A-Z]{3}|NEUTRAL|AIRBUS','[A-Z]{3}|NWAA|NEUTRAL|AIRBUS');
end;
$$;

create or replace function public.art003_manage(capability text, operation text, data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  t text := data->>'type';
  b text := data->>'brand';
  why text := trim(data->>'reason');
  current_asset art003.assets%rowtype;
  lease art003.claims%rowtype;
  upload art003.uploads%rowtype;
  cleanup_batch jsonb;
  missing text[];
  stage text := data->>'digest';
  prefix text;
  alias_kind text := data->>'kind';
  alias_identifier text := data->>'identifier';
  page integer := least(10000,greatest(0,coalesce((data->>'page')::integer,0)));
  v integer;
  key text;
  timestamp_now timestamptz;
begin
  if capability is null or capability !~ '^[a-f0-9]{64}$' or not exists
    (select 1 from art003.gateway where digest=sha256(convert_to(capability,'UTF8'))
     union all select 1 from art003.storage_gateway where digest=sha256(convert_to(capability,'UTF8'))) then
    raise exception 'artwork gateway required' using errcode='42501';
  end if;
  if operation='dashboard' then
    return jsonb_build_object(
      'assets', coalesce((select jsonb_agg(to_jsonb(a) order by a.active desc,a.id,a.revision desc)
        from (select * from art003.assets order by active desc,id,revision desc limit 64 offset page*64) a),'[]'::jsonb),
      'assetCount',(select count(*) from art003.assets),
      'operatorAliases',coalesce((select jsonb_agg(to_jsonb(a) order by type_code,kind,identifier) from art003.operator_aliases a),'[]'::jsonb),
      'aliases', coalesce((select jsonb_agg(to_jsonb(a) order by a.type_code) from art003.aliases a),'[]'::jsonb),
      'queue', art003.queue(50,false),
      'audit', coalesce((select jsonb_agg(to_jsonb(a) order by a.event_id desc) from
        (select * from art003.audit order by event_id desc limit 50) a),'[]'::jsonb),
      'history', coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at desc) from
        (select * from art003.claims where started_at is not null order by created_at desc limit 50) a),'[]'::jsonb));
  elsif operation='queue' then
    return art003.queue(50,true);
  elsif operation='inspect' then
    select * into lease from art003.claims where id=(data->>'claim')::uuid;
    if not found then return '{"error":"claim-missing"}'; end if;
    return to_jsonb(lease) || jsonb_build_object(
      'remaining',art003.pending(lease.visual_type,lease.brand),
      'next_revisions',(select jsonb_object_agg(slot,1+coalesce(
        (select max(a.revision) from art003.assets a where a.type_code=lease.visual_type and a.brand=slot),0))
        from unnest(art003.pending(lease.visual_type,lease.brand)) slot),
      'published',coalesce((select jsonb_agg(jsonb_build_object('id',u.asset_id,'revision',u.revision,
        'brand',a.brand,'pngSha256',a.asset->>'pngSha256','webpSha256',a.asset->>'webpSha256'))
        from art003.uploads u join art003.assets a on (a.id,a.revision)=(u.asset_id,u.revision)
        where u.claim=lease.id and u.state='published'),'[]'::jsonb));
  end if;

  -- A short transaction lock serializes metadata commits, never HTTP uploads
  -- or image decoding. Lease time is read after acquiring the lock.
  perform pg_advisory_xact_lock(73003003);
  timestamp_now := clock_timestamp();
  if operation='cleanup' then
    with candidates as (
      select u.digest from art003.uploads u
      where u.state in ('staged','discarded') and u.expires_at<timestamp_now-interval '5 minutes'
        and not exists (select 1 from art003.assets a where a.asset->>'src'=u.png or a.asset->>'webp'=u.webp)
      order by u.expires_at limit 12
    ), discarded as (
      update art003.uploads u set state='discarded' from candidates c where u.digest=c.digest
      returning u.digest,u.png,u.webp
    ) select coalesce(jsonb_agg(to_jsonb(d)),'[]'::jsonb) into cleanup_batch from discarded d;
    return cleanup_batch;
  elsif operation='cleanup-complete' then
    update art003.uploads u set state='cleaned'
      where u.digest=stage and u.state='discarded' and not exists
        (select 1 from storage.objects o where o.bucket_id='aero-art003-delivery' and o.name in (u.png,u.webp));
    if not found then return '{"error":"cleanup-incomplete"}'; end if;
  elsif operation='operator-alias' then
    if why is null or length(why) not between 1 and 240 or coalesce(t,'') !~ '^[A-Z][A-Z0-9]{1,3}$'
      or not (coalesce(alias_kind,'')='exact' and coalesce(alias_identifier,'') ~ '^[A-Z][A-Z0-9]{2,7}$' or
              coalesce(alias_kind,'')='prefix' and coalesce(alias_identifier,'') ~ '^[A-Z]{3}$')
      then return '{"error":"invalid-operator-alias"}'; end if;
    if b is null then
      delete from art003.operator_aliases a where a.type_code=t and a.kind=alias_kind
        and a.identifier=alias_identifier;
    else
      if b !~ '^([A-Z]{3}|NWAA)$' or exists (
        select 1 from art003.operator_aliases a where a.type_code=t and a.brand<>b
          and (alias_kind='prefix' and a.kind='exact' and a.identifier ~ ('^'||alias_identifier||'[0-9][A-Z0-9]{0,4}$')
            or alias_kind='exact' and a.kind='prefix' and alias_identifier ~ ('^'||a.identifier||'[0-9][A-Z0-9]{0,4}$'))
      ) then return '{"error":"operator-alias-conflict"}'; end if;
      if (select count(*) from art003.operator_aliases)>=128 and not exists
        (select 1 from art003.operator_aliases a where (a.type_code,a.kind,a.identifier)=(t,alias_kind,alias_identifier))
      then return '{"error":"alias-capacity"}'; end if;
      insert into art003.operator_aliases values(t,alias_kind,alias_identifier,b,why)
        on conflict on constraint operator_aliases_pkey do update set brand=excluded.brand,reason=excluded.reason;
    end if;
    insert into art003.audit(action,target,reason)
      values('operator alias',t||'/'||alias_identifier||' → '||coalesce(b,'removed'),why);
  elsif operation in ('disable','reject','replace') then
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
    select * into lease from art003.claims where id=(data->>'claim')::uuid;
    if found then
      if lease.run_id<>(data->>'run')::uuid or lease.visual_type<>t or lease.brand<>b
        then return '{"error":"claim-conflict"}'; end if;
      return to_jsonb(lease);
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
      returning * into lease;
    return to_jsonb(lease);
  elsif operation in ('start','release','fail','stage','activate') then
    select * into lease from art003.claims where id=(data->>'claim')::uuid;
    if not found then return '{"error":"claim-missing"}'; end if;
    if operation in ('stage','activate') then
      v := (data->>'revision')::integer;
      key := lower(t||'-'||b);
      if t is distinct from lease.visual_type or b is null or not b=any(lease.requested)
        then return '{"error":"claim-scope"}'; end if;
      if coalesce(stage,'') !~ '^[a-f0-9]{64}$' then return '{"error":"invalid-stage"}'; end if;
      select * into upload from art003.uploads where digest=stage and art003.uploads.claim=lease.id;
      if upload.state='published' then
        return jsonb_build_object('ok',true,'id',upload.asset_id,'revision',upload.revision,'duplicate',true);
      end if;
      if upload.state in ('discarded','cleaned') then return '{"error":"lease-ended"}'; end if;
    elsif (operation='fail' and lease.status='failed') or (operation='release' and lease.status='released') then
      if lease.reason=why then return to_jsonb(lease); end if;
      return '{"error":"claim-conflict"}';
    end if;
    if lease.status<>'claimed' or lease.expires_at<=timestamp_now then return '{"error":"lease-ended"}'; end if;
    if operation='start' then
      update art003.claims set started_at=coalesce(started_at,timestamp_now) where id=lease.id returning * into lease;
      return to_jsonb(lease);
    elsif operation in ('fail','release') then
      if why is null or length(why) not between 1 and 240 then raise exception 'reason required'; end if;
      update art003.claims set status=case when operation='fail' then 'failed' else 'released' end,
        reason=why where id=lease.id returning * into lease;
      if operation='fail' then
        update art003.groups set failure_count=failure_count+1,retry_after=timestamp_now+interval '1 hour'
          where visual_type=lease.visual_type and brand=lease.brand;
      end if;
      return to_jsonb(lease);
    end if;
    if lease.started_at is null then return '{"error":"claim-not-started"}'; end if;
    if not b=any(art003.pending(t,lease.brand)) then return '{"error":"dependency-satisfied"}'; end if;
    -- A branded file can only publish once neutral art for this group exists.
    if b<>'NEUTRAL' and 'NEUTRAL'=any(art003.pending(t,lease.brand)) then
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
    if current_asset.id is null and (select count(*) from art003.assets where active)>=512
      then return '{"error":"artwork-capacity"}'; end if;
    prefix := 'r'||v||'/'||t||'/'||b||'/'||left(stage,48);
    if data->'asset'->>'src' is distinct from prefix||'.png' or
       data->'asset'->>'webp' is distinct from prefix||'.webp'
       then return '{"error":"invalid-stage"}'; end if;
    if operation='stage' then
      if upload.digest is null then
        if (select count(*) from art003.uploads u where u.claim=lease.id and u.state='staged')>=4
          then return '{"error":"stage-limit"}'; end if;
        insert into art003.uploads(digest,claim,png,webp,expires_at)
          values(stage,lease.id,prefix||'.png',prefix||'.webp',lease.expires_at);
      end if;
      return jsonb_build_object('ok',true,'staged',true);
    end if;
    if upload.digest is null or upload.expires_at<=timestamp_now then return '{"error":"lease-ended"}'; end if;
    -- The gateway has re-read both immutable objects and verified their actual hashes.
    -- Recheck both records under the activation lock before replacing active metadata.
    if (select count(*) from storage.objects o where o.bucket_id='aero-art003-delivery'
      and o.name in (upload.png,upload.webp))<>2 then return '{"error":"storage-incomplete"}'; end if;
    update art003.assets set active=false where id=current_asset.id and revision=current_asset.revision;
    insert into art003.assets values(key,v,t,b,data->>'manufacturer',data->>'model',true,data->>'provenance',data->'asset');
    update art003.uploads set state='published',asset_id=key,revision=v where digest=stage;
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

drop table art003.files;
