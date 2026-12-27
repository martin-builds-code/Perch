-- Revocation applies even to previously built immutable Vercel deployments.
create table art003.production_publisher_access (
  singleton boolean primary key default true check (singleton),
  digest bytea not null check (octet_length(digest)=32),
  expires_at timestamptz not null
);
alter table art003.production_publisher_access enable row level security;
revoke all on art003.production_publisher_access from public, anon, authenticated;

create function public.art003_publish_control(capability text, publisher_digest text, operation text, data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  valid_until timestamptz;
begin
  if capability is null or capability !~ '^[a-f0-9]{64}$' or not exists
    (select 1 from art003.storage_gateway where digest=sha256(convert_to(capability,'UTF8'))) then
    return '{"error":"publisher-required"}';
  end if;
  if publisher_digest is null or publisher_digest !~ '^[a-f0-9]{64}$' then
    return '{"error":"publisher-required"}';
  end if;
  -- Revocation and the delegated database transaction are ordered by this lock.
  select expires_at into valid_until from art003.production_publisher_access
    where singleton and digest=decode(publisher_digest,'hex') for share;
  if valid_until is null or valid_until<=clock_timestamp() then
    return '{"error":"publisher-required"}';
  end if;
  if operation='health' then return '{"ok":true}'; end if;
  if operation is null or operation not in
    ('queue','inspect','claim','start','release','fail','stage','activate','cleanup','cleanup-complete') then
    return '{"error":"unsupported-operation"}';
  end if;
  return public.art003_manage(capability,operation,data);
end;
$$;
revoke execute on function public.art003_publish_control(text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.art003_publish_control(text,text,text,jsonb) to anon;
