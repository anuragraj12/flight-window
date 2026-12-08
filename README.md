# ✈︎ Flight Window

See what's below your plane window, even in flight mode.

Save your flight before you board (e.g. BLR → DEL). The app downloads the map along your route. In the air, your phone's GPS works without any signal, so Flight Window shows:

- your live position, altitude, ground speed, heading and arrival time
- the city or peak below you, and what's coming up on your **left** or **right**
- which side of the plane to sit on for the best view
- **Scan your boarding pass** (photo, screenshot or PDF): reads the IATA barcode on the phone to get airline, flight, route, date and seat, then works out your window side
- **3D views**: satellite imagery on real terrain, a chase camera, and a **Window view** that puts the camera at your seat, at your GPS altitude, looking out your side of the plane, framed by a cabin window and wing with blinking nav and strobe lights
- **Night mode**: glowing road networks, warm city light and black rivers drawn from OpenStreetMap data, like the view on a night flight
- **What you're flying over**: rivers you cross, national parks, tiger and biosphere reserves, mountain ranges and plateaus, state borders and the Tropic of Cancer, with a heads-up about a minute before each one
- **Flight story**: a shareable image at landing with your route, rivers crossed, states, reserves and the Tropic of Cancer
- Downloads keep going if you leave the app (Background Fetch on Android) and resume where they stopped otherwise
- Smooth 60 fps camera that glides between GPS fixes; real-time simulator (1×, 10×, 60×); tap the screen to hide all controls

- **Share a cab after landing**: tell the app where you're headed (an area, never an address) and it finds people from your flight, or flights landing within 40 minutes, whose route really fits yours. Names stay hidden until both say yes; then there's a meeting point, drop order, chat, a fair fare split and a "Pay with UPI" button. Women-only matching, groups of up to three, rides *to* the airport too, and everything is deleted 24 hours after landing. Without a server it runs as a demo with simulated co-passengers (`?rides=demo`)

## How it works

- **Installable PWA** (Vite + MapLibre GL) with a Workbox service worker for the app shell
- **OpenFreeMap** vector tiles; a custom MapLibre protocol serves tiles, fonts and sprites from Cache Storage first
- A **corridor download** along the great-circle route: wide at low zooms and detailed near the line and both airports
- Bundled **OurAirports** (3,245 airports) and **Natural Earth** (cities, peaks, landmarks) data
- **Simulate** mode to try a flight on the ground
- Boarding passes decoded with **zxing-wasm** (QR, Aztec, PDF417) and **pdf.js**; nothing leaves the device
- 3D: **Sentinel-2 cloudless** imagery (EOX), **AWS Terrain Tiles** (Terrarium) and **NASA Black Marble** night lights

## Reading tickets

- Boarding-pass barcode first (airline, flight, route, date, seat, PNR, name), then the printed text for departure/arrival times: the text layer of PDFs, or text read from photos and screenshots on the phone (Tesseract, served from `/ocr`, copied there by `scripts/copy-ocr.mjs` on build). With no barcode, everything comes from the text (`src/ticketText.js`). A missing landing time is estimated from departure time + distance. Connecting tickets let you pick the flight.

## Ride share

- Matching rules live in `src/rides/match.js` (same direction from the airport, at most ~18 extra minutes for anyone, timing that respects checked bags, seat rows and how long each person will wait) and are mirrored in Postgres in `supabase/migrations/`.
- No accounts: each phone has a random secret token and the server stores only its SHA-256. Tables are closed to the public API key; the app can only call the `ride_*` functions, which return names and areas only after both people accept. PNRs never leave the phone (a salted hash stops one boarding pass being used twice).
- Server: Supabase project `flight-companion` (Mumbai), set in `src/rides/config.js`. For a new server, run the files in `supabase/migrations/` in order and change the URL and publishable key there (or set `VITE_RIDE_API_URL` / `VITE_RIDE_API_KEY`).
- Chat filter: words in `src/rides/moderation.js` (abuse incl. Hindi/Hinglish, sexual, flirty, heavily emotional) are hidden as ** before messages are stored; the sender is warned first, and after 5 filtered messages they can't send more in that cab. After editing the list, run `node supabase/seed_words.mjs > supabase/migrations/20261208000500_ride_words.sql` and apply it.
- Prices: cards lead with the % saved (surge raises solo and shared fares alike). Rupee amounts are a range for the landing time's demand band (weekday 8–11 and 17–21, weekend 18–22 = busy; 23–5 = late night), widened when rain is forecast (Open-Meteo). Real fares entered after booking are stored anonymously (`ride_fares`: airport, km, time band, fare) and, once a city/band has 5+, replace the starting guesses (`ride_fare_stats`).
- Age ranges: 18+ only, shown as a range; optional "near my age" matching (same or next range).
- Tests: `npm test` (matching rules, ticket text, chat filter). `tests/rides_db.py` runs the database functions against a local Postgres.

## Run locally

```bash
npm install
npm run dev
```

Deploy: import the repo into Vercel (Vite preset, no settings needed).

## Data & credits

Map data © OpenStreetMap contributors, tiles by OpenFreeMap / OpenMapTiles. Airports from OurAirports (public domain). Airlines from OpenFlights (ODbL). Places, rivers, lakes, regions and states from Natural Earth (public domain). Satellite imagery: Sentinel-2 cloudless – https://s2maps.eu by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024), free for non-commercial use with attribution. Terrain: Mapzen / AWS Terrain Tiles. Night lights: NASA Black Marble.
