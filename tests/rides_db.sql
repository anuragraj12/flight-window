\set ON_ERROR_STOP 1
set role anon;
-- anon can't read tables
do $$ begin perform 1 from ride_requests; raise exception 'LEAK'; exception when insufficient_privilege then raise notice 'ok: tables closed'; end $$;
do $$ begin perform ride_uid(repeat('a',40)); raise exception 'LEAK2'; exception when insufficient_privilege then raise notice 'ok: helpers closed'; end $$;
create temp table t(k text, v text);
