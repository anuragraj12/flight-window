// Ride share server (Supabase). Both values are public by design: the key can only call the
// ride_* functions, which check each phone's secret token. Empty = demo mode only.
// Can be overridden at build time with VITE_RIDE_API_URL / VITE_RIDE_API_KEY.
export const RIDE_API_URL = import.meta.env?.VITE_RIDE_API_URL || '';
export const RIDE_API_KEY = import.meta.env?.VITE_RIDE_API_KEY || '';
