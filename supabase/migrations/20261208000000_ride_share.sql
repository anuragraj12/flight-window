-- Flight Companion · ride share
-- Privacy design:
--   * No accounts. Each phone has a random secret token; only its SHA-256 is stored.
--   * Tables have row-level security on and NO policies, so the public API key cannot read them.
--     The app talks only to the functions below, which check the token and return just what
--     that person may see (no names or exact areas until both people accept).
--   * Locations are area centres rounded to ~1 km. PNRs are never sent, only a salted hash.
--   * Everything about a ride is deleted 24 hours after landing (12 h after departure for rides
--     to the airport). Safety reports are kept for 90 days.

create extension if not exists pgcrypto with schema extensions;

-- ---------- tables ----------
create table public.ride_cities (
  code text primary key,
  city text not null,
  ap_lon float8 not null,
  ap_lat float8 not null,
  base int not null, per_km int not null, fee int not null,
  terminals jsonb not null default '{}'
);

create table public.ride_users (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  created_at timestamptz not null default now()
);

create table public.ride_groups (
  id uuid primary key default gen_random_uuid(),
  airport text not null references public.ride_cities(code),
  direction text not null,
  terminal text,
  booker uuid,
  fare_total int check (fare_total between 50 and 20000),
  vpa text check (length(vpa) <= 120),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table public.ride_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.ride_users(id) on delete cascade,
  direction text not null check (direction in ('from', 'to')),
  airport text not null references public.ride_cities(code),
  terminal text check (length(terminal) <= 20),
  flight_key text not null check (length(flight_key) between 3 and 40),
  flight_label text check (length(flight_label) <= 12),
  at timestamptz not null,
  seat text check (length(seat) <= 4),
  checked_bag boolean not null default false,
  wait_min int not null default 20 check (wait_min between 0 and 45),
  area text not null check (length(area) between 1 and 60),
  lon float8 not null check (lon between 60 and 100),
  lat float8 not null check (lat between 5 and 40),
  people int not null default 1 check (people between 1 and 3),
  big_bags int not null default 1 check (big_bags between 0 and 6),
  women_only boolean not null default false,
  gender text check (gender in ('f', 'm', 'x')),
  first_name text not null check (length(first_name) between 1 and 24),
  pnr_hash text check (pnr_hash ~ '^[0-9a-f]{64}$'),
  verified boolean not null default false,
  status text not null default 'open' check (status in ('open', 'grouped', 'cancelled')),
  group_id uuid references public.ride_groups(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table public.ride_groups add constraint ride_groups_booker_fk
  foreign key (booker) references public.ride_requests(id) on delete set null;
-- one boarding pass can only be used once per flight (stops one pass being used to go fishing)
create unique index ride_requests_pnr_once on public.ride_requests (flight_key, pnr_hash)
  where pnr_hash is not null and status <> 'cancelled';
create unique index ride_requests_one_per_flight on public.ride_requests (user_id, flight_key, direction)
  where status <> 'cancelled';
create index ride_requests_pool on public.ride_requests (airport, direction, at) where status = 'open';
create index ride_requests_group on public.ride_requests (group_id);

create table public.ride_interests (
  id uuid primary key default gen_random_uuid(),
  from_req uuid not null references public.ride_requests(id) on delete cascade,
  to_req uuid not null references public.ride_requests(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  unique (from_req, to_req)
);
create index ride_interests_to on public.ride_interests (to_req);

create table public.ride_messages (
  id bigint generated always as identity primary key,
  group_id uuid not null references public.ride_groups(id) on delete cascade,
  req_id uuid references public.ride_requests(id) on delete cascade,
  body text not null check (length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index ride_messages_group on public.ride_messages (group_id, id);

create table public.ride_blocks (
  user_id uuid not null references public.ride_users(id) on delete cascade,
  blocked uuid not null references public.ride_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked)
);

create table public.ride_reports (
  id bigint generated always as identity primary key,
  reporter uuid references public.ride_users(id) on delete set null,
  reported uuid references public.ride_users(id) on delete set null,
  reason text not null check (length(reason) <= 40),
  details text check (length(details) <= 500),
  created_at timestamptz not null default now()
);

create table public.ride_rate (
  user_id uuid not null references public.ride_users(id) on delete cascade,
  kind text not null,
  at timestamptz not null default now()
);
create index ride_rate_idx on public.ride_rate (user_id, kind, at);

do $$ declare t text; begin
  foreach t in array array['ride_cities','ride_users','ride_groups','ride_requests','ride_interests','ride_messages','ride_blocks','ride_reports','ride_rate'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ---------- helpers (not callable from the app) ----------
create function public.ride_uid(p_token text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare h text; u uuid;
begin
  if p_token is null or length(p_token) < 32 or length(p_token) > 128 then raise exception 'bad token'; end if;
  h := encode(digest(p_token, 'sha256'), 'hex');
  select id into u from ride_users where token_hash = h;
  if u is null then insert into ride_users (token_hash) values (h) on conflict (token_hash) do nothing returning id into u; end if;
  if u is null then select id into u from ride_users where token_hash = h; end if;
  return u;
end $$;

create function public.ride_rate_check(p_uid uuid, p_kind text, p_max int, p_window interval) returns void
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from ride_rate where user_id = p_uid and kind = p_kind and at > now() - p_window) >= p_max then
    raise exception 'Too many tries. Please wait a little and try again.';
  end if;
  insert into ride_rate (user_id, kind) values (p_uid, p_kind);
end $$;

create function public.ride_km(lon1 float8, lat1 float8, lon2 float8, lat2 float8) returns float8
language sql immutable as $$
  select 2 * 6371 * asin(sqrt(power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lon2 - lon1) / 2), 2)))
$$;

create function public.ride_bearing(lon1 float8, lat1 float8, lon2 float8, lat2 float8) returns float8
language sql immutable as $$
  select mod((degrees(atan2(sin(radians(lon2 - lon1)) * cos(radians(lat2)),
    cos(radians(lat1)) * sin(radians(lat2)) - sin(radians(lat1)) * cos(radians(lat2)) * cos(radians(lon2 - lon1)))) + 360)::numeric, 360)::float8
$$;

create function public.ride_fare(c public.ride_cities, k float8) returns int
language sql immutable as $$ select round(c.base + c.per_km * k + c.fee)::int $$;

-- minutes since epoch when this person is ready to leave
create function public.ride_ready(r public.ride_requests) returns float8
language plpgsql immutable as $$
declare rw int; dep int;
begin
  if r.direction = 'to' then return extract(epoch from r.at) / 60; end if;
  rw := nullif(regexp_replace(coalesce(r.seat, ''), '\D', '', 'g'), '')::int;
  dep := case when rw is null then 10 when rw <= 10 then 5 when rw <= 20 then 10 else 15 end;
  return extract(epoch from r.at) / 60 + dep + case when r.checked_bag then 25 else 0 end;
end $$;

-- timing, who may ride with whom, direction from the airport, blocks
create function public.ride_pair_basic(a public.ride_requests, b public.ride_requests) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare c ride_cities; ra float8; rb float8; da float8; db float8; diff float8;
begin
  if a.id = b.id or a.user_id = b.user_id or a.direction <> b.direction or a.airport <> b.airport then return false; end if;
  if a.direction = 'to' then
    if abs(extract(epoch from a.at - b.at)) / 60 > 45 then return false; end if;
  else
    if a.flight_key <> b.flight_key and abs(extract(epoch from a.at - b.at)) / 60 > 40 then return false; end if;
    ra := ride_ready(a); rb := ride_ready(b);
    if abs(ra - rb) > (case when ra <= rb then a.wait_min else b.wait_min end) then return false; end if;
  end if;
  if a.women_only and b.gender is distinct from 'f' then return false; end if;
  if b.women_only and a.gender is distinct from 'f' then return false; end if;
  if a.people + b.people > 4 then return false; end if;
  if exists (select 1 from ride_blocks where (user_id = a.user_id and blocked = b.user_id) or (user_id = b.user_id and blocked = a.user_id)) then return false; end if;
  select * into c from ride_cities where code = a.airport;
  da := ride_km(c.ap_lon, c.ap_lat, a.lon, a.lat); db := ride_km(c.ap_lon, c.ap_lat, b.lon, b.lat);
  if da >= 4 and db >= 4 then
    diff := abs(mod((ride_bearing(c.ap_lon, c.ap_lat, a.lon, a.lat) - ride_bearing(c.ap_lon, c.ap_lat, b.lon, b.lat) + 540)::numeric, 360) - 180);
    if diff > 35 then return false; end if;
  end if;
  return true;
end $$;

-- Shortest drop (or pickup) order in which nobody's detour is too long.
-- Returns null when there is none. members[i] = {id, solo_km, extra_min, solo_fare, share}
create function public.ride_route(p_reqs uuid[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  rs ride_requests[]; c ride_cities; n int; perms int[]; p int; i int; k int;
  lon0 float8; lat0 float8; tot float8; along float8[]; solo float8[]; ok boolean; extra float8;
  best_tot float8; best_along float8[]; best_ord int[]; ord int[]; shared int; sumsolo int; out jsonb := '[]';
begin
  select array_agg(r order by array_position(p_reqs, r.id)) into rs from ride_requests r where r.id = any(p_reqs);
  n := coalesce(array_length(rs, 1), 0);
  if n < 1 or n > 3 then return null; end if;
  select * into c from ride_cities where code = rs[1].airport;
  for i in 1..n loop solo[i] := ride_km(c.ap_lon, c.ap_lat, rs[i].lon, rs[i].lat) * 1.3; end loop;
  perms := case n when 1 then array[[1]] when 2 then array[[1,2],[2,1]] else array[[1,2,3],[1,3,2],[2,1,3],[2,3,1],[3,1,2],[3,2,1]] end;
  for p in 1..array_length(perms, 1) loop
    lon0 := c.ap_lon; lat0 := c.ap_lat; tot := 0; along := array_fill(0::float8, array[n]); ord := perms[p:p][1:n];
    for k in 1..n loop
      i := perms[p][k];
      tot := tot + ride_km(lon0, lat0, rs[i].lon, rs[i].lat) * 1.3;
      along[i] := tot; lon0 := rs[i].lon; lat0 := rs[i].lat;
    end loop;
    ok := true;
    for i in 1..n loop
      extra := greatest(0, along[i] - solo[i]);
      if extra > greatest(3, 0.25 * solo[i]) and extra / 25 * 60 > 18 then ok := false; end if;
    end loop;
    if ok and (best_tot is null or tot < best_tot) then
      best_tot := tot; best_along := along;
      best_ord := array(select perms[p][x] from generate_series(1, n) x);
    end if;
  end loop;
  if best_tot is null then return null; end if;
  shared := ride_fare(c, best_tot);
  sumsolo := (select sum(ride_fare(c, s)) from unnest(solo) s);
  for i in 1..n loop
    out := out || jsonb_build_object('id', rs[i].id, 'solo_km', round(solo[i]::numeric, 1),
      'extra_min', round(greatest(0, best_along[i] - solo[i]) / 25 * 60),
      'solo_fare', ride_fare(c, solo[i]), 'share', round(shared::numeric * ride_fare(c, solo[i]) / sumsolo));
  end loop;
  return jsonb_build_object('total_km', round(best_tot::numeric, 1), 'shared_fare', shared,
    'order', (select jsonb_agg(rs[o].id) from unnest(best_ord) o), 'members', out);
end $$;

-- What `me` may see about another request before anyone accepts: no name, no exact area.
create function public.ride_summary(me public.ride_requests, o public.ride_requests, rt jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m jsonb; t jsonb; c ride_cities; apart float8;
begin
  select * into c from ride_cities where code = me.airport;
  select x into m from jsonb_array_elements(rt->'members') x where x->>'id' = me.id::text;
  select x into t from jsonb_array_elements(rt->'members') x where x->>'id' = o.id::text;
  apart := ride_km(me.lon, me.lat, o.lon, o.lat);
  return jsonb_build_object(
    'req', o.id, 'same_flight', me.flight_key = o.flight_key, 'flight_label', case when me.flight_key = o.flight_key then null else o.flight_label end,
    'heading', case when apart < 2.5 then 'near you' else 'about ' || (round(apart * 2) / 2)::text || ' km from you' end,
    'direction_word', (array['north','north-east','east','south-east','south','south-west','west','north-west'])[(round(ride_bearing(c.ap_lon, c.ap_lat, o.lon, o.lat) / 45)::int % 8) + 1],
    'my_extra_min', (m->>'extra_min')::int, 'their_extra_min', (t->>'extra_min')::int,
    'my_share', (m->>'share')::int, 'my_solo', (m->>'solo_fare')::int,
    'wait_min', round(abs(ride_ready(me) - ride_ready(o))),
    'verified', o.verified, 'checked_bag', o.checked_bag, 'people', o.people, 'big_bags', o.big_bags,
    'women_only', o.women_only and me.women_only,
    'group_size', coalesce((select count(*) from ride_requests g where g.group_id = o.group_id and o.group_id is not null), 0));
end $$;

create function public.ride_mine(p_uid uuid, p_req uuid) returns public.ride_requests
language plpgsql stable security definer set search_path = public as $$
declare r ride_requests;
begin
  select * into r from ride_requests where id = p_req and user_id = p_uid and status <> 'cancelled' and expires_at > now();
  if r.id is null then raise exception 'This ride request has ended.'; end if;
  return r;
end $$;

create function public.ride_cleanup() returns void
language sql security definer set search_path = public as $$
  delete from ride_requests where expires_at < now() or (status = 'cancelled' and created_at < now() - interval '1 hour');
  delete from ride_groups g where g.expires_at < now() or not exists (select 1 from ride_requests r where r.group_id = g.id);
  delete from ride_rate where at < now() - interval '1 day';
  delete from ride_reports where created_at < now() - interval '90 days';
  delete from ride_users u where u.created_at < now() - interval '1 day'
    and not exists (select 1 from ride_requests r where r.user_id = u.id)
    and not exists (select 1 from ride_blocks b where b.user_id = u.id or b.blocked = u.id)
    and not exists (select 1 from ride_reports p where p.reporter = u.id or p.reported = u.id);
$$;

-- Put two requests (or a request and an existing group) together. Returns the group id.
create function public.ride_join(a public.ride_requests, b public.ride_requests) returns uuid
language plpgsql security definer set search_path = public as $$
declare g uuid; ids uuid[]; m public.ride_requests;
begin
  if a.group_id is not null and b.group_id is not null then raise exception 'You are both already sharing a cab.'; end if;
  if a.group_id is null and b.group_id is null then
    if not ride_pair_basic(a, b) or ride_route(array[a.id, b.id]) is null then raise exception 'This ride no longer fits, sorry.'; end if;
    insert into ride_groups (airport, direction, terminal, expires_at)
      values (a.airport, a.direction, coalesce(a.terminal, b.terminal), greatest(a.expires_at, b.expires_at)) returning id into g;
    update ride_requests set group_id = g, status = 'grouped' where id in (a.id, b.id);
    return g;
  end if;
  if b.group_id is not null then m := a; a := b; b := m; end if;   -- a is in the group, b joins
  g := a.group_id;
  ids := array(select id from ride_requests where group_id = g order by created_at);
  if array_length(ids, 1) >= 3 then raise exception 'That cab is already full.'; end if;
  for m in select * from ride_requests where group_id = g loop
    if not ride_pair_basic(m, b) then raise exception 'This ride no longer fits, sorry.'; end if;
  end loop;
  if (select sum(people) from ride_requests where group_id = g) + b.people > 4 then raise exception 'That cab is already full.'; end if;
  if ride_route(ids || b.id) is null then raise exception 'This ride no longer fits, sorry.'; end if;
  update ride_requests set group_id = g, status = 'grouped' where id = b.id;
  update ride_groups set expires_at = greatest(expires_at, b.expires_at), fare_total = null, booker = null, vpa = null where id = g;
  insert into ride_messages (group_id, body) values (g, b.first_name || ' joined the cab.');
  return g;
end $$;

-- ---------- the API the app calls ----------

-- Create or update my request for a flight. p: {direction, airport, terminal, flight_key, flight_label, at,
-- seat, checked_bag, wait_min, area, lon, lat, people, big_bags, women_only, gender, first_name, pnr_hash, verified}
create function public.ride_create(p_token text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; r ride_requests; t timestamptz; exp timestamptz; dir text;
begin
  u := ride_uid(p_token);
  perform ride_cleanup();
  perform ride_rate_check(u, 'create', 10, interval '1 day');
  dir := coalesce(p->>'direction', 'from');
  t := (p->>'at')::timestamptz;
  if t < now() - interval '6 hours' or t > now() + interval '60 days' then raise exception 'That flight time does not look right.'; end if;
  exp := t + case when dir = 'to' then interval '12 hours' else interval '24 hours' end;
  if not exists (select 1 from ride_cities where code = p->>'airport') then raise exception 'Ride share is not available at this airport yet.'; end if;
  select * into r from ride_requests where user_id = u and flight_key = p->>'flight_key' and direction = dir and status <> 'cancelled';
  if r.id is not null and r.group_id is not null then raise exception 'You are already sharing a cab for this flight. Leave it first to change your details.'; end if;
  if r.id is null then
    insert into ride_requests (user_id, direction, airport, terminal, flight_key, flight_label, at, seat, checked_bag, wait_min,
      area, lon, lat, people, big_bags, women_only, gender, first_name, pnr_hash, verified, expires_at)
    values (u, dir, p->>'airport', nullif(p->>'terminal', ''), p->>'flight_key', p->>'flight_label', t, nullif(p->>'seat', ''),
      coalesce((p->>'checked_bag')::boolean, false), coalesce((p->>'wait_min')::int, 20),
      p->>'area', round((p->>'lon')::numeric, 2), round((p->>'lat')::numeric, 2),
      coalesce((p->>'people')::int, 1), coalesce((p->>'big_bags')::int, 1), coalesce((p->>'women_only')::boolean, false),
      nullif(p->>'gender', ''), trim(p->>'first_name'), nullif(p->>'pnr_hash', ''),
      coalesce((p->>'verified')::boolean, false) and nullif(p->>'pnr_hash', '') is not null, exp)
    returning * into r;
  else
    update ride_requests set terminal = nullif(p->>'terminal', ''), flight_label = p->>'flight_label', at = t, seat = nullif(p->>'seat', ''),
      checked_bag = coalesce((p->>'checked_bag')::boolean, false), wait_min = coalesce((p->>'wait_min')::int, 20),
      area = p->>'area', lon = round((p->>'lon')::numeric, 2), lat = round((p->>'lat')::numeric, 2),
      people = coalesce((p->>'people')::int, 1), big_bags = coalesce((p->>'big_bags')::int, 1),
      women_only = coalesce((p->>'women_only')::boolean, false), gender = nullif(p->>'gender', ''), first_name = trim(p->>'first_name'),
      expires_at = exp
    where id = r.id returning * into r;
    delete from ride_interests where (from_req = r.id or to_req = r.id) and status = 'pending';
  end if;
  return jsonb_build_object('id', r.id, 'expires_at', r.expires_at);
exception when unique_violation then
  raise exception 'This boarding pass is already being used for ride share on this flight.';
end $$;

create function public.ride_cancel(p_token text, p_req uuid) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid; r ride_requests;
begin
  u := ride_uid(p_token);
  select * into r from ride_requests where id = p_req and user_id = u;
  if r.id is null then return; end if;
  if r.group_id is not null then perform ride_leave(p_token, r.group_id); end if;
  delete from ride_requests where id = r.id;
end $$;

-- People I could share with, best first. Includes whether we already asked each other.
create function public.ride_candidates(p_token text, p_req uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; me ride_requests; o ride_requests; rt jsonb; ids uuid[]; out jsonb := '[]'; s jsonb; ok boolean; m ride_requests;
begin
  u := ride_uid(p_token); me := ride_mine(u, p_req);
  perform ride_rate_check(u, 'search', 120, interval '1 hour');
  if me.group_id is not null then
    ids := array(select id from ride_requests where group_id = me.group_id order by created_at);
    if array_length(ids, 1) >= 3 then return out; end if;
  end if;
  for o in select * from ride_requests where airport = me.airport and direction = me.direction and status = 'open'
      and expires_at > now() and user_id <> u and at between me.at - interval '3 hours' and me.at + interval '3 hours' loop
    if exists (select 1 from ride_interests where status = 'declined' and ((from_req = me.id and to_req = o.id) or (from_req = o.id and to_req = me.id))) then continue; end if;
    if me.group_id is null then
      if not ride_pair_basic(me, o) then continue; end if;
      rt := ride_route(array[me.id, o.id]);
    else
      ok := true;
      for m in select * from ride_requests where group_id = me.group_id loop
        if not ride_pair_basic(m, o) then ok := false; end if;
      end loop;
      if not ok or (select sum(people) from ride_requests where group_id = me.group_id) + o.people > 4 then continue; end if;
      rt := ride_route(ids || o.id);
    end if;
    if rt is null then continue; end if;
    s := ride_summary(me, o, rt) || jsonb_build_object(
      'asked', exists (select 1 from ride_interests where from_req = me.id and to_req = o.id and status = 'pending'),
      'asked_me', (select id from ride_interests where from_req = o.id and to_req = me.id and status = 'pending'));
    out := out || s;
  end loop;
  return coalesce((select jsonb_agg(x order by (x->>'same_flight')::boolean desc, (x->>'my_solo')::int - (x->>'my_share')::int desc) from jsonb_array_elements(out) x), '[]');
end $$;

create function public.ride_ask(p_token text, p_req uuid, p_target uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; me ride_requests; o ride_requests; back uuid; g uuid;
begin
  u := ride_uid(p_token); me := ride_mine(u, p_req);
  perform ride_rate_check(u, 'ask', 20, interval '1 hour');
  select * into o from ride_requests where id = p_target and status <> 'cancelled' and expires_at > now();
  if o.id is null or o.user_id = u then raise exception 'This person is no longer looking.'; end if;
  if o.group_id is not null and me.group_id is not null then raise exception 'You are both already sharing a cab.'; end if;
  select id into back from ride_interests where from_req = o.id and to_req = me.id and status = 'pending';
  if back is not null then                       -- they asked me too: it's a match
    g := ride_join(me, o);
    update ride_interests set status = 'accepted' where id = back;
    insert into ride_interests (from_req, to_req, status) values (me.id, o.id, 'accepted') on conflict (from_req, to_req) do update set status = 'accepted';
    return jsonb_build_object('group', g);
  end if;
  insert into ride_interests (from_req, to_req) values (me.id, o.id)
    on conflict (from_req, to_req) do update set status = 'pending', created_at = now() where ride_interests.status <> 'declined';
  return jsonb_build_object('asked', true);
end $$;

create function public.ride_respond(p_token text, p_interest uuid, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; i ride_interests; me ride_requests; o ride_requests; g uuid;
begin
  u := ride_uid(p_token);
  select * into i from ride_interests where id = p_interest and status = 'pending';
  if i.id is null then raise exception 'This request has ended.'; end if;
  me := ride_mine(u, i.to_req);
  select * into o from ride_requests where id = i.from_req and status <> 'cancelled';
  if o.id is null then raise exception 'They are no longer looking.'; end if;
  if not p_accept then update ride_interests set status = 'declined' where id = i.id; return jsonb_build_object('declined', true); end if;
  g := ride_join(o, me);
  update ride_interests set status = 'accepted' where id = i.id;
  return jsonb_build_object('group', g);
end $$;

-- Everything the app needs on one poll: my request, asks in and out, my cab group and new messages.
create function public.ride_inbox(p_token text, p_req uuid, p_after bigint default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; me ride_requests; grp ride_groups; rt jsonb; ids uuid[]; members jsonb := '[]'; x record; inc jsonb := '[]'; o ride_requests; c ride_cities; tot int; sumsolo int;
begin
  u := ride_uid(p_token);
  select * into me from ride_requests where id = p_req and user_id = u;
  if me.id is null or me.expires_at < now() then return jsonb_build_object('ended', true); end if;
  select * into c from ride_cities where code = me.airport;
  for x in select i.id iid, r.* from ride_interests i join ride_requests r on r.id = i.from_req
      where i.to_req = me.id and i.status = 'pending' and r.status <> 'cancelled' and r.expires_at > now() loop
    select * into o from ride_requests where id = x.id;
    rt := ride_route(array[me.id, o.id]);
    if rt is null or not ride_pair_basic(me, o) then continue; end if;
    inc := inc || (ride_summary(me, o, rt) || jsonb_build_object('interest', x.iid));
  end loop;
  if me.group_id is not null then
    select * into grp from ride_groups where id = me.group_id;
    ids := array(select id from ride_requests where group_id = grp.id order by created_at);
    rt := ride_route(ids);
    sumsolo := (select sum((m->>'solo_fare')::int) from jsonb_array_elements(rt->'members') m);
    for x in select r.*, m.value mv from ride_requests r join jsonb_array_elements(rt->'members') m on m.value->>'id' = r.id::text where r.group_id = grp.id loop
      members := members || jsonb_build_object('req', x.id, 'me', x.id = me.id, 'first_name', x.first_name, 'area', x.area,
        'lon', x.lon, 'lat', x.lat, 'verified', x.verified, 'people', x.people, 'big_bags', x.big_bags, 'checked_bag', x.checked_bag,
        'seat_row', nullif(regexp_replace(coalesce(x.seat, ''), '\D', '', 'g'), ''), 'same_flight', x.flight_key = me.flight_key,
        'flight_label', x.flight_label, 'solo_fare', (x.mv->>'solo_fare')::int, 'extra_min', (x.mv->>'extra_min')::int,
        'share', case when grp.fare_total is not null then round(grp.fare_total::numeric * (x.mv->>'solo_fare')::int / sumsolo) else (x.mv->>'share')::int end);
    end loop;
  end if;
  return jsonb_build_object(
    'request', jsonb_build_object('id', me.id, 'status', me.status, 'area', me.area, 'airport', me.airport, 'expires_at', me.expires_at),
    'incoming', inc,
    'outgoing', coalesce((select jsonb_agg(jsonb_build_object('req', to_req, 'status', status)) from ride_interests where from_req = me.id), '[]'),
    'group', case when grp.id is null then null else jsonb_build_object(
      'id', grp.id, 'terminal', grp.terminal, 'meet', c.terminals->>coalesce(grp.terminal, ''), 'members', members,
      'order', rt->'order', 'shared_fare', rt->'shared_fare', 'total_km', rt->'total_km',
      'booker', grp.booker, 'fare_total', grp.fare_total, 'vpa', grp.vpa,
      'big_bags', (select sum(big_bags) from ride_requests where group_id = grp.id)) end,
    'messages', case when grp.id is null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'from', m.req_id, 'mine', m.req_id = me.id,
      'body', m.body, 'at', m.created_at) order by m.id) from ride_messages m where m.group_id = grp.id and m.id > coalesce(p_after, 0)), '[]') end);
end $$;

create function public.ride_send(p_token text, p_req uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid; me ride_requests;
begin
  u := ride_uid(p_token); me := ride_mine(u, p_req);
  if me.group_id is null then raise exception 'You are not sharing a cab yet.'; end if;
  perform ride_rate_check(u, 'send', 40, interval '10 minutes');
  insert into ride_messages (group_id, req_id, body) values (me.group_id, me.id, left(trim(p_body), 500));
end $$;

-- "I booked the cab": total fare and the UPI ID the others pay to.
create function public.ride_booked(p_token text, p_req uuid, p_total int, p_vpa text) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid; me ride_requests;
begin
  u := ride_uid(p_token); me := ride_mine(u, p_req);
  if me.group_id is null then raise exception 'You are not sharing a cab yet.'; end if;
  if p_vpa !~* '^[a-z0-9._-]{2,64}@[a-z][a-z0-9.-]{1,64}$' then raise exception 'That UPI ID does not look right.'; end if;
  update ride_groups set booker = me.id, fare_total = p_total, vpa = lower(trim(p_vpa)) where id = me.group_id;
  insert into ride_messages (group_id, body) values (me.group_id, me.first_name || ' booked the cab: ₹' || p_total || ' in total.');
end $$;

create function public.ride_leave(p_token text, p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid; me ride_requests;
begin
  u := ride_uid(p_token);
  select * into me from ride_requests where group_id = p_group and user_id = u;
  if me.id is null then return; end if;
  update ride_requests set group_id = null, status = 'open' where id = me.id;
  delete from ride_interests where from_req = me.id or to_req = me.id;
  if (select count(*) from ride_requests where group_id = p_group) < 2 then
    update ride_requests set group_id = null, status = 'open' where group_id = p_group;
    delete from ride_groups where id = p_group;
  else
    update ride_groups set booker = null, fare_total = null, vpa = null where id = p_group;
    insert into ride_messages (group_id, body) values (p_group, me.first_name || ' left the cab.');
  end if;
end $$;

-- Block someone (by their request id, which is all I ever see) and optionally report them.
create function public.ride_block(p_token text, p_req uuid, p_target uuid, p_reason text default null, p_details text default null) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid; me ride_requests; o ride_requests;
begin
  u := ride_uid(p_token); me := ride_mine(u, p_req);
  select * into o from ride_requests where id = p_target;
  if o.id is null or o.user_id = u then return; end if;
  insert into ride_blocks (user_id, blocked) values (u, o.user_id) on conflict do nothing;
  if p_reason is not null then
    perform ride_rate_check(u, 'report', 10, interval '1 day');
    insert into ride_reports (reporter, reported, reason, details) values (u, o.user_id, left(p_reason, 40), left(p_details, 500));
  end if;
  update ride_interests set status = 'declined' where (from_req = me.id and to_req = o.id) or (from_req = o.id and to_req = me.id);
  if me.group_id is not null and me.group_id = o.group_id then perform ride_leave(p_token, me.group_id); end if;
end $$;

-- Delete everything this phone has stored on the server (blocks and reports it made stay, unlinked).
create function public.ride_forget_me(p_token text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare u uuid; g uuid;
begin
  select id into u from ride_users where token_hash = encode(digest(p_token, 'sha256'), 'hex');
  if u is null then return; end if;
  for g in select group_id from ride_requests where user_id = u and group_id is not null loop perform ride_leave(p_token, g); end loop;
  delete from ride_requests where user_id = u;
  update ride_reports set reporter = null where reporter = u;
  delete from ride_users where id = u;
end $$;

-- ---------- permissions: only the API functions are callable ----------
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.ride_create(text, jsonb), public.ride_cancel(text, uuid), public.ride_candidates(text, uuid),
  public.ride_ask(text, uuid, uuid), public.ride_respond(text, uuid, boolean), public.ride_inbox(text, uuid, bigint),
  public.ride_send(text, uuid, text), public.ride_booked(text, uuid, int, text), public.ride_leave(text, uuid),
  public.ride_block(text, uuid, uuid, text, text), public.ride_forget_me(text) to anon, authenticated;
