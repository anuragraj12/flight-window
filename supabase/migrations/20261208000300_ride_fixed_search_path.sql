-- Pin the search path of the small maths helpers (Supabase security advisor).
alter function public.ride_km(float8, float8, float8, float8) set search_path = '';
alter function public.ride_bearing(float8, float8, float8, float8) set search_path = '';
alter function public.ride_fare(public.ride_cities, float8) set search_path = '';
alter function public.ride_ready(public.ride_requests) set search_path = '';
