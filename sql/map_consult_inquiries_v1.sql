-- Weekly reporting reads the private schema through the office's existing privileged connector.
-- The original record is immutable from the ingest role, including on retries and follow-ups.
create schema map_consult_private;
revoke all on schema map_consult_private from public, anon, authenticated;
grant usage on schema map_consult_private to anon;

create table map_consult_private.inquiries (
  request_id uuid primary key,
  door_id text not null check (door_id ~ '^(door|cmp|raw)-[0-9a-f]{16}$'),
  kind text not null check (kind in ('door','adjacent','repeat','unit')),
  sale_a text,
  sale_b text,
  received_at timestamptz not null,
  check ((kind = 'door' and sale_a is null and sale_b is null) or
         (kind <> 'door' and sale_a is not null and sale_b is not null and sale_a <> sale_b
          and sale_a ~ '^[A-Z0-9]{12,36}$' and sale_b ~ '^[A-Z0-9]{12,36}$'))
);
create index inquiries_received_at on map_consult_private.inquiries (received_at);
alter table map_consult_private.inquiries enable row level security;
revoke all on map_consult_private.inquiries from public, anon, authenticated;
grant insert on map_consult_private.inquiries to anon;

create table map_consult_private.intake_credential (
  singleton boolean primary key check (singleton),
  token_sha256 bytea not null check (octet_length(token_sha256) = 32)
);
alter table map_consult_private.intake_credential enable row level security;
revoke all on map_consult_private.intake_credential from public, anon, authenticated;

-- The verifier can read a single digest. Input comes from a server-only request header.
create function map_consult_private.intake_authorized() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from map_consult_private.intake_credential
    where token_sha256 = pg_catalog.sha256(pg_catalog.convert_to(
      (pg_catalog.current_setting('request.headers', true)::jsonb ->> 'x-hg-map-intake'), 'UTF8'))
  );
$$;
revoke all on function map_consult_private.intake_authorized() from public, anon, authenticated;
grant execute on function map_consult_private.intake_authorized() to anon;
create policy verified_intake on map_consult_private.inquiries for insert to anon
  with check ((select map_consult_private.intake_authorized()));

create function public.hg_record_map_inquiry_v1(p_record jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if not map_consult_private.intake_authorized() then
    raise insufficient_privilege using message = 'Map inquiry intake unavailable';
  end if;
  if p_record is null then return; end if;
  insert into map_consult_private.inquiries (request_id, door_id, kind, sale_a, sale_b, received_at)
  values ((p_record->>'request_id')::uuid, p_record->>'door_id', p_record->>'kind',
          p_record->>'sale_a', p_record->>'sale_b', (p_record->>'received_at')::timestamptz)
  on conflict do nothing;
end;
$$;
revoke all on function public.hg_record_map_inquiry_v1(jsonb) from public, anon, authenticated;
grant execute on function public.hg_record_map_inquiry_v1(jsonb) to anon;
notify pgrst, 'reload schema';
