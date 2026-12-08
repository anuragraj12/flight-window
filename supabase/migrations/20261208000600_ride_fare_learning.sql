-- Ride share: learn real cab prices from fares people enter after booking.
-- Each row is anonymous (no person, no group, no exact place): airport, route length, time band, fare.

create table if not exists public.ride_fares (
  id bigint generated always as identity primary key,
  group_key uuid unique,                 -- only to avoid counting one cab twice; groups themselves are deleted after the trip
  airport text not null references public.ride_cities(code),
  direction text not null,
  km numeric not null check (km > 0 and km < 300),
  band text not null check (band in ('peak', 'night', 'normal')),
  fare int not null check (fare between 50 and 20000),
  model int not null,                    -- what the city formula said, to learn the ratio
  created_at timestamptz not null default now()
);
alter table public.ride_fares enable row level security;
revoke all on public.ride_fares from anon, authenticated;
create index if not exists ride_fares_city on public.ride_fares (airport, band, created_at);

-- Demand band of a moment in India time: weekday 8–11 and 17–21, weekend 18–22 = peak; 23–5 = night.
create or replace function public.ride_band(t timestamptz) returns text
language sql immutable set search_path = '' as $$
  select case
    when h >= 23 or h < 5 then 'night'
    when (dow between 1 and 5 and ((h >= 8 and h < 11) or (h >= 17 and h < 21))) or (dow in (0, 6) and h >= 18 and h < 22) then 'peak'
    else 'normal' end
  from (select extract(hour from t at time zone 'Asia/Kolkata')::int h, extract(dow from t at time zone 'Asia/Kolkata')::int dow) x
$$;

-- "I booked the cab": also records the real fare (anonymously) so estimates keep improving.
create or replace function public.ride_booked(p_token text, p_req uuid, p_total int, p_vpa text) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid; me ride_requests; rt jsonb; c ride_cities; km numeric;
begin
  u := ride_uid(p_token); me := ride_mine(u, p_req);
  if me.group_id is null then raise exception 'You are not sharing a cab yet.'; end if;
  if p_vpa !~* '^[a-z0-9._-]{2,64}@[a-z][a-z0-9.-]{1,64}$' then raise exception 'That UPI ID does not look right.'; end if;
  update ride_groups set booker = me.id, fare_total = p_total, vpa = lower(trim(p_vpa)) where id = me.group_id;
  insert into ride_messages (group_id, body) values (me.group_id, me.first_name || ' booked the cab: ₹' || p_total || ' in total.');
  rt := ride_route(array(select id from ride_requests where group_id = me.group_id order by created_at));
  select * into c from ride_cities where code = me.airport;
  km := (rt->>'total_km')::numeric;
  if km > 0 and p_total between 50 and 20000 then
    insert into ride_fares (group_key, airport, direction, km, band, fare, model)
      values (me.group_id, me.airport, me.direction, km, ride_band(me.at), p_total, ride_fare(c, km::float8))
      on conflict (group_key) do update set fare = excluded.fare, km = excluded.km, model = excluded.model;
  end if;
end $$;

-- Public, aggregate only: how real fares compare with the formula, per time band (last 120 days).
-- A band is used once it has at least 5 fares.
create or replace function public.ride_fare_stats(p_airport text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(band, jsonb_build_object('n', n, 'factor', round(factor::numeric, 3), 'lo', round(lo::numeric, 3), 'hi', round(hi::numeric, 3))), '{}')
  from (
    select band, count(*) n,
      percentile_cont(0.5) within group (order by fare::float8 / model) factor,
      percentile_cont(0.2) within group (order by fare::float8 / model) lo,
      percentile_cont(0.8) within group (order by fare::float8 / model) hi
    from ride_fares where airport = p_airport and created_at > now() - interval '120 days'
    group by band having count(*) >= 5
  ) s
$$;

-- old fare rows are not needed after 120 days
create or replace function public.ride_cleanup() returns void
language sql security definer set search_path = public as $$
  delete from ride_requests where expires_at < now() or (status = 'cancelled' and created_at < now() - interval '1 hour');
  delete from ride_groups g where g.expires_at < now() or not exists (select 1 from ride_requests r where r.group_id = g.id);
  delete from ride_rate where at < now() - interval '1 day';
  delete from ride_reports where created_at < now() - interval '90 days';
  delete from ride_fares where created_at < now() - interval '120 days';
  delete from ride_users u where u.created_at < now() - interval '1 day'
    and not exists (select 1 from ride_requests r where r.user_id = u.id)
    and not exists (select 1 from ride_blocks b where b.user_id = u.id or b.blocked = u.id)
    and not exists (select 1 from ride_reports p where p.reporter = u.id or p.reported = u.id);
$$;

revoke execute on function public.ride_band(timestamptz) from public, anon, authenticated;
grant execute on function public.ride_fare_stats(text) to anon, authenticated;
