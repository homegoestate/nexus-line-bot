-- Only @604gpqef. Never store source/user IDs, raw transcripts or webhook IDs.
create schema hg_faq604;
revoke all on schema hg_faq604 from public, anon, authenticated;
grant usage on schema hg_faq604 to anon;
create table hg_faq604.roles(
 capability text primary key check(capability in ('write','report')),
 digest bytea not null check(octet_length(digest)=32)
);
create table hg_faq604.events(
 receipt text primary key check(receipt ~ '^[0-9a-f]{64}$'),
 day date not null default (now() at time zone 'Asia/Taipei')::date,
 kind text not null check(kind in ('miss','clarify','yes','no')),
 question text,
 topic text check(topic ~ '^[a-z0-9-]{1,32}$'),
 check ((kind in ('yes','no') and topic is not null and question is null) or
        (kind in ('miss','clarify') and question is not null and char_length(question) between 4 and 60
        and question collate "C" ~ '^[一-鿿？、]+$'))
);
create index faq604_events_day on hg_faq604.events(day);
alter table hg_faq604.roles enable row level security;
alter table hg_faq604.events enable row level security;
revoke all on all tables in schema hg_faq604 from public, anon, authenticated, service_role;
-- Privileged code stays off the exposed schema. Header material is never persisted.
create function hg_faq604.check_access(cap text) returns void
 language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from hg_faq604.roles where capability=cap and digest=pg_catalog.sha256(
    pg_catalog.convert_to(nullif(pg_catalog.current_setting('request.headers',true),'')::jsonb->>'x-hg-faq604','UTF8')))
 then raise insufficient_privilege using message='Unavailable'; end if;
end;
$$;
create function hg_faq604.record_one(data jsonb) returns boolean
 language plpgsql security definer set search_path='' as $$
begin
 perform hg_faq604.check_access('write');
 if data is null then return true; end if;
 delete from hg_faq604.events where day < (now() at time zone 'Asia/Taipei')::date - 29;
 insert into hg_faq604.events(receipt,kind,question,topic)
 values(data->>'receipt',data->>'kind',data->>'question',data->>'topic')
 on conflict(receipt) do nothing;
 return found;
end;
$$;
create function hg_faq604.report() returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare floor_day date := (now() at time zone 'Asia/Taipei')::date - 29;
begin
 perform hg_faq604.check_access('report');
 return jsonb_build_object(
 'days',30,'updatedAt',now(),
 'unanswered',coalesce((select jsonb_agg(to_jsonb(s) order by s.count desc,s.last desc,s.question) from (
   select kind,question,count(*) as count,max(day) as last,
    (array_agg(topic order by day desc,receipt) filter(where topic is not null))[1] as "suggestedId"
   from hg_faq604.events where day>=floor_day and kind in ('miss','clarify') group by kind,question
 ) s),'[]'::jsonb),
 'feedback',coalesce((select jsonb_agg(to_jsonb(s) order by s.no desc,s.last desc,s.id) from (
   select topic as id,count(*) filter(where kind='yes') as yes,count(*) filter(where kind='no') as no,max(day) as last
   from hg_faq604.events where day>=floor_day and kind in ('yes','no') group by topic
 ) s),'[]'::jsonb));
end;
$$;
create function public.hg_faq604_record_v1(data jsonb) returns boolean
 language sql security invoker set search_path='' as $$ select hg_faq604.record_one(data); $$;
create function public.hg_faq604_report_v1() returns jsonb
 language sql stable security invoker set search_path='' as $$ select hg_faq604.report(); $$;
revoke all on all functions in schema hg_faq604 from public,anon,authenticated,service_role;
revoke all on function public.hg_faq604_record_v1(jsonb),public.hg_faq604_report_v1() from public,anon,authenticated,service_role;
grant execute on function hg_faq604.record_one(jsonb),hg_faq604.report(),public.hg_faq604_record_v1(jsonb),public.hg_faq604_report_v1() to anon;
notify pgrst, 'reload schema';
