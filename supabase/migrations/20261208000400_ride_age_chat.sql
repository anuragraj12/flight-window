-- Ride share: age ranges (adults only, optional "near my age" matching) and the chat filter.

alter table public.ride_requests
  add column if not exists age_band text check (age_band in ('18-24', '25-34', '35-44', '45-59', '60+')),
  add column if not exists age_near boolean not null default false,
  add column if not exists flagged int not null default 0;

create table if not exists public.ride_words (
  kind text not null check (kind in ('word', 'emoji')),
  ord int not null,
  pattern text not null,
  primary key (kind, ord)
);
alter table public.ride_words enable row level security;
revoke all on public.ride_words from anon, authenticated;

-- Hide offensive / sexual / affectionate / heavily emotional words as ** (same patterns as src/rides/moderation.js).
create or replace function public.ride_mask(t text) returns text
language plpgsql stable security definer set search_path = public as $$
declare w text; e text;
begin
  if t is null then return t; end if;
  select string_agg(pattern, '|' order by ord) into w from ride_words where kind = 'word';
  select string_agg(pattern, '|' order by ord) into e from ride_words where kind = 'emoji';
  if w is not null then t := regexp_replace(t, '(?<![[:alnum:]_])(?:' || w || ')(?![[:alnum:]_])', '**', 'gi'); end if;
  if e is not null then t := regexp_replace(t, '(?:' || e || ')' || chr(65039) || '?', '**', 'g'); end if;
  return t;
end $$;

create or replace function public.ride_age_idx(b text) returns int
language sql immutable set search_path = '' as $$
  select array_position(array['18-24', '25-34', '35-44', '45-59', '60+'], b)
$$;

-- timing, who may ride with whom (now also age), direction from the airport, blocks
create or replace function public.ride_pair_basic(a public.ride_requests, b public.ride_requests) returns boolean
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
  if (a.age_near or b.age_near) and (ride_age_idx(a.age_band) is null or ride_age_idx(b.age_band) is null
      or abs(ride_age_idx(a.age_band) - ride_age_idx(b.age_band)) > 1) then return false; end if;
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

create or replace function public.ride_summary(me public.ride_requests, o public.ride_requests, rt jsonb) returns jsonb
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
    'women_only', o.women_only and me.women_only, 'age_band', o.age_band,
    'group_size', coalesce((select count(*) from ride_requests g where g.group_id = o.group_id and o.group_id is not null), 0));
end $$;

create or replace function public.ride_create(p_token text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; r ride_requests; t timestamptz; exp timestamptz; dir text; nm text;
begin
  u := ride_uid(p_token);
  perform ride_cleanup();
  perform ride_rate_check(u, 'create', 10, interval '1 day');
  dir := coalesce(p->>'direction', 'from');
  t := (p->>'at')::timestamptz;
  if t < now() - interval '6 hours' or t > now() + interval '60 days' then raise exception 'That flight time does not look right.'; end if;
  exp := t + case when dir = 'to' then interval '12 hours' else interval '24 hours' end;
  if not exists (select 1 from ride_cities where code = p->>'airport') then raise exception 'Ride share is not available at this airport yet.'; end if;
  if ride_age_idx(p->>'age_band') is null then raise exception 'Pick your age range. Ride share is for adults (18+).'; end if;
  nm := trim(p->>'first_name');
  if nm is null or nm = '' or ride_mask(nm) <> nm then raise exception 'Please use your real first name.'; end if;
  select * into r from ride_requests where user_id = u and flight_key = p->>'flight_key' and direction = dir and status <> 'cancelled';
  if r.id is not null and r.group_id is not null then raise exception 'You are already sharing a cab for this flight. Leave it first to change your details.'; end if;
  if r.id is null then
    insert into ride_requests (user_id, direction, airport, terminal, flight_key, flight_label, at, seat, checked_bag, wait_min,
      area, lon, lat, people, big_bags, women_only, gender, first_name, pnr_hash, verified, age_band, age_near, expires_at)
    values (u, dir, p->>'airport', nullif(p->>'terminal', ''), p->>'flight_key', p->>'flight_label', t, nullif(p->>'seat', ''),
      coalesce((p->>'checked_bag')::boolean, false), coalesce((p->>'wait_min')::int, 20),
      p->>'area', round((p->>'lon')::numeric, 2), round((p->>'lat')::numeric, 2),
      coalesce((p->>'people')::int, 1), coalesce((p->>'big_bags')::int, 1), coalesce((p->>'women_only')::boolean, false),
      nullif(p->>'gender', ''), nm, nullif(p->>'pnr_hash', ''),
      coalesce((p->>'verified')::boolean, false) and nullif(p->>'pnr_hash', '') is not null,
      p->>'age_band', coalesce((p->>'age_near')::boolean, false), exp)
    returning * into r;
  else
    update ride_requests set terminal = nullif(p->>'terminal', ''), flight_label = p->>'flight_label', at = t, seat = nullif(p->>'seat', ''),
      checked_bag = coalesce((p->>'checked_bag')::boolean, false), wait_min = coalesce((p->>'wait_min')::int, 20),
      area = p->>'area', lon = round((p->>'lon')::numeric, 2), lat = round((p->>'lat')::numeric, 2),
      people = coalesce((p->>'people')::int, 1), big_bags = coalesce((p->>'big_bags')::int, 1),
      women_only = coalesce((p->>'women_only')::boolean, false), gender = nullif(p->>'gender', ''), first_name = nm,
      age_band = p->>'age_band', age_near = coalesce((p->>'age_near')::boolean, false), expires_at = exp
    where id = r.id returning * into r;
    delete from ride_interests where (from_req = r.id or to_req = r.id) and status = 'pending';
  end if;
  return jsonb_build_object('id', r.id, 'expires_at', r.expires_at);
exception when unique_violation then
  raise exception 'This boarding pass is already being used for ride share on this flight.';
end $$;

create or replace function public.ride_inbox(p_token text, p_req uuid, p_after bigint default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid; me ride_requests; grp ride_groups; rt jsonb; ids uuid[]; members jsonb := '[]'; x record; inc jsonb := '[]'; o ride_requests; c ride_cities; sumsolo int;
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
        'age_band', x.age_band,
        'seat_row', nullif(regexp_replace(coalesce(x.seat, ''), '\D', '', 'g'), ''), 'same_flight', x.flight_key = me.flight_key,
        'flight_label', x.flight_label, 'solo_fare', (x.mv->>'solo_fare')::int, 'extra_min', (x.mv->>'extra_min')::int,
        'share', case when grp.fare_total is not null then round(grp.fare_total::numeric * (x.mv->>'solo_fare')::int / sumsolo) else (x.mv->>'share')::int end);
    end loop;
  end if;
  return jsonb_build_object(
    'request', jsonb_build_object('id', me.id, 'status', me.status, 'area', me.area, 'airport', me.airport, 'expires_at', me.expires_at, 'flagged', me.flagged),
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

-- Messages are filtered before they are stored. After 5 filtered messages, that person can't send more in this cab.
create or replace function public.ride_send(p_token text, p_req uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid; me ride_requests; body text; clean text;
begin
  u := ride_uid(p_token); me := ride_mine(u, p_req);
  if me.group_id is null then raise exception 'You are not sharing a cab yet.'; end if;
  if me.flagged >= 5 then raise exception 'Your messages in this cab are stopped because of repeated language warnings.'; end if;
  perform ride_rate_check(u, 'send', 40, interval '10 minutes');
  body := left(trim(p_body), 500);
  if body = '' then return; end if;
  clean := ride_mask(body);
  if clean <> body then update ride_requests set flagged = flagged + 1 where id = me.id; end if;
  insert into ride_messages (group_id, req_id, body) values (me.group_id, me.id, clean);
end $$;

revoke execute on function public.ride_mask(text), public.ride_age_idx(text) from public, anon, authenticated;
