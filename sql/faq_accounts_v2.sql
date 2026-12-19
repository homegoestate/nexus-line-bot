-- A missing account denotes a reply produced by the previous, main-only release.
-- Replacing the two internal functions retains the existing role grants and header checks.
set local lock_timeout='5s';
alter table hg_faq604.events
 add column account text not null default '@604gpqef'
 constraint faq_service_account check(account in ('@604gpqef','@528scwxf','@375umdzq'));
create or replace function hg_faq604.record_one(data jsonb) returns boolean
 language plpgsql security definer set search_path='' as $$
begin
 perform hg_faq604.check_access('write');
 if data is null then return true; end if;
 delete from hg_faq604.events where day < (now() at time zone 'Asia/Taipei')::date - 29;
 insert into hg_faq604.events(receipt,kind,question,topic,account)
 values(data->>'receipt',data->>'kind',data->>'question',data->>'topic',
 case when data ? 'account' then data->>'account' else '@604gpqef' end)
 on conflict(receipt) do nothing;
 return found;
end;
$$;
create or replace function hg_faq604.report() returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare floor_day date := (now() at time zone 'Asia/Taipei')::date - 29;
begin
 perform hg_faq604.check_access('report');
 return jsonb_build_object(
 'days',30,'updatedAt',now(),
 'unanswered',coalesce((select jsonb_agg(to_jsonb(s) order by s.count desc,s.last desc,s.question,s.account) from (
   select account,kind,question,count(*) as count,max(day) as last,
    (array_agg(topic order by day desc,receipt) filter(where topic is not null))[1] as "suggestedId"
   from hg_faq604.events where day>=floor_day and kind in ('miss','clarify') group by account,kind,question
 ) s),'[]'::jsonb),
 'feedback',coalesce((select jsonb_agg(to_jsonb(s) order by s.no desc,s.last desc,s.id,s.account) from (
   select account,topic as id,count(*) filter(where kind='yes') as yes,count(*) filter(where kind='no') as no,max(day) as last
   from hg_faq604.events where day>=floor_day and kind in ('yes','no') group by account,topic
 ) s),'[]'::jsonb));
end;
$$;
