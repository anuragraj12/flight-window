-- Hourly clean-up so ride data is deleted on time even when nobody is using the app.
create extension if not exists pg_cron;
select cron.schedule('ride-cleanup', '17 * * * *', 'select public.ride_cleanup()');
