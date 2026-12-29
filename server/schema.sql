create extension if not exists pg_cron;
create extension if not exists pg_net;

create table public.sinichka_config (key text primary key, value text not null);
create table public.sinichka_devices (
  id uuid primary key,
  secret_hash text not null,
  sub jsonb,
  tz text not null check (('2026-01-01 00:00+00'::timestamptz at time zone tz) is not null),
  reminders jsonb not null default '[]',
  done jsonb not null default '[]',
  updated_at timestamptz not null default now()
);
create table public.sinichka_sent (
  device_id uuid references public.sinichka_devices on delete cascade,
  key text, sent_at timestamptz not null default now(),
  primary key (device_id, key)
);
alter table public.sinichka_config enable row level security;
alter table public.sinichka_devices enable row level security;
alter table public.sinichka_sent enable row level security;
revoke all on public.sinichka_config, public.sinichka_devices, public.sinichka_sent from anon, authenticated;
grant all on public.sinichka_config, public.sinichka_devices, public.sinichka_sent to service_role;

insert into public.sinichka_config values ('cron_secret', encode(extensions.gen_random_bytes(32), 'hex'));

-- какие напоминания пора отправить (окно 10 минут на случай сбоя)
create function public.sinichka_due(p_now timestamptz)
returns table (device_id uuid, key text, title text, body text)
language sql stable set search_path = '' as $$
  select d.id,
    (r->>'id') || '|' || x.day || '|' || (r->>'time') || '|' || (r->>'before'),
    r->>'title',
    case when (r->>'before')::int = 1440 then 'Завтра в ' when (r->>'before')::int > 0 then 'Сегодня в ' else 'Пора! ' end || (r->>'time')
  from public.sinichka_devices d
  cross join lateral jsonb_array_elements(d.reminders) r
  cross join lateral (select (p_now at time zone d.tz)::date + g as day from generate_series(-1, 1) g) x
  cross join lateral (select ((x.day + (r->>'time')::time) - make_interval(mins => (r->>'before')::int)) at time zone d.tz as at) f
  where d.sub is not null
    and f.at <= p_now and f.at > p_now - interval '10 minutes'
    and f.at > to_timestamp((r->>'since')::bigint / 1000.0) - interval '1 minute'
    and case r->>'type'
      when 'once' then (r->>'date')::date = x.day
      when 'daily' then x.day >= (r->>'start')::date
      else x.day >= (r->>'start')::date and (r->'days') @> to_jsonb(extract(isodow from x.day)::int) end
    and not d.done ? ((r->>'id') || '|' || x.day)
    and not exists (select 1 from public.sinichka_sent s where s.device_id = d.id
      and s.key = (r->>'id') || '|' || x.day || '|' || (r->>'time') || '|' || (r->>'before'))
$$;

-- забрать на отправку ровно один раз
create function public.sinichka_claim()
returns table (device_id uuid, key text, title text, body text, sub jsonb)
language sql volatile set search_path = '' as $$
  with q as (select * from public.sinichka_due(now())),
  c as (insert into public.sinichka_sent (device_id, key) select q.device_id, q.key from q on conflict do nothing returning sinichka_sent.device_id, sinichka_sent.key)
  select q.device_id, q.key, q.title, q.body, d.sub from q
  join c on c.device_id = q.device_id and c.key = q.key
  join public.sinichka_devices d on d.id = q.device_id
$$;

-- раз в минуту: функцию зовём, только если есть что отправить
create function public.sinichka_tick() returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.sinichka_due(now())) then
    perform net.http_post(
      url := 'https://dsauvqhlogpswodwalwx.supabase.co/functions/v1/sinichka',
      body := '{"action":"send"}'::jsonb,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select value from public.sinichka_config where key = 'cron_secret')),
      timeout_milliseconds := 20000);
  end if;
end $$;
revoke all on function public.sinichka_due(timestamptz), public.sinichka_claim(), public.sinichka_tick() from public, anon, authenticated;
grant execute on function public.sinichka_due(timestamptz), public.sinichka_claim() to service_role;

select cron.schedule('sinichka-tick', '* * * * *', 'select public.sinichka_tick()');
select cron.schedule('sinichka-clean', '17 20 * * *', $$
  delete from public.sinichka_sent where sent_at < now() - interval '4 days';
  delete from cron.job_run_details where end_time < now() - interval '2 days' and jobid in (select jobid from cron.job where jobname like 'sinichka-%');
$$);
