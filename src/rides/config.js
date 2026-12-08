// Ride share server (Supabase project "flight-companion", Mumbai). Both values are public by design:
// the publishable key can only call the ride_* functions, which check each phone's secret token.
// Override at build time with VITE_RIDE_API_URL / VITE_RIDE_API_KEY; empty both for demo mode only.
export const RIDE_API_URL = import.meta.env?.VITE_RIDE_API_URL ?? 'https://pputwvsbqvvwxmgepxgx.supabase.co';
export const RIDE_API_KEY = import.meta.env?.VITE_RIDE_API_KEY ?? 'sb_publishable_mi99LkV6ZbUl_I9F04d1TA_LdwB-hov';
