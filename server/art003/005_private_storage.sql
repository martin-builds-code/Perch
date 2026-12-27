-- Isolated ART-003 Preview only. The gateway capability is set separately.
-- The legacy fixture keeps its original path and Storage bytes.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('aero-art003-delivery','aero-art003-delivery',false,1048576,array['image/webp','image/png']);

create table art003.storage_gateway (digest bytea primary key check (octet_length(digest)=32));
alter table art003.storage_gateway enable row level security;

create table art003.uploads (
  digest text primary key check (digest ~ '^[a-f0-9]{64}$'),
  claim uuid not null references art003.claims(id),
  png text not null unique,
  webp text not null unique,
  expires_at timestamptz not null,
  state text not null default 'staged' check (state in ('staged','published','discarded','cleaned')),
  asset_id text,
  revision integer,
  foreign key (asset_id,revision) references art003.assets(id,revision)
);
create index uploads_cleanup on art003.uploads(expires_at) where state in ('staged','discarded');
alter table art003.uploads enable row level security;

create function art003.storage_access(operation text, bucket text, object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  with request as (
    select coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb as headers
  )
  select exists (select 1 from art003.storage_gateway, request where digest =
      sha256(convert_to(headers->>'x-art003-gateway','UTF8')))
    and case
      when bucket='aero-art003' then operation='read' and object_name in
        ('r1/A35K/VIR/virgin-fixture.png','r1/A35K/VIR/virgin-fixture.webp')
      when bucket='aero-art003-delivery' then exists (
        select 1 from art003.uploads u, request
        where object_name in (u.png,u.webp) and case operation
          when 'write' then u.state='staged' and u.expires_at>now()
          when 'delete' then u.state='discarded' and u.expires_at<now()-interval '5 minutes'
            and not exists (select 1 from art003.assets a where object_name in (a.asset->>'src',a.asset->>'webp'))
          when 'read' then u.state='published' or
            (headers->>'x-art003-mode'='staging' and u.state in ('staged','discarded'))
          else false end)
      else false end;
$$;
revoke execute on function art003.storage_access(text,text,text) from public, anon, authenticated;
grant execute on function art003.storage_access(text,text,text) to anon;

create policy art003_gateway_read on storage.objects for select to anon
using (bucket_id in ('aero-art003','aero-art003-delivery') and art003.storage_access('read',bucket_id,name));
create policy art003_gateway_stage on storage.objects for insert to anon
with check (bucket_id='aero-art003-delivery' and art003.storage_access('write',bucket_id,name));
create policy art003_gateway_cleanup on storage.objects for delete to anon
using (bucket_id='aero-art003-delivery' and art003.storage_access('delete',bucket_id,name));
-- No update policy. Upserts cannot replace an immutable object.
