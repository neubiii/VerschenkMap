# Architecture

A feature-based Vue single-page application. A managed Supabase backend and one protected serverless endpoint for AI image analysis are planned. There are no separate services, queues or SSR.

## Current structure

```text
src/
  App.vue                 # renders the current route
  router.ts               # Vue Router: / (Explore), /post, /profile, /sign-in, /sign-up
  supabase.ts             # the single Supabase client, from VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY
  components/layout/      # DashboardLayout (sidebar + optional header slot), AppSidebar, DashboardHeader
  components/map/         # mapDefaults: OSM tiles and the development fallback centre, shared by both maps
  features/discovery/     # ExploreView, DiscoveryMap, discoveryRadius, demo listings
  features/posting/       # PostingView and its steps: photo approach, items, pickup location, review
  features/auth/          # session state, Supabase Auth calls, AuthView (sign in / sign up), ProfileView
supabase/migrations/      # versioned SQL: tables, RLS, the public read function (see data model)
```

Each view wraps itself in `DashboardLayout`, so a view's header stays before the navigation in focus order. Further feature folders (`ai-posting/`, `thank-you/`) are added when they get real code, and so are Pinia and `api/`.

## Authentication

- **Supabase Auth** with email and password. `supabase.ts` creates the client only when both environment variables are set; without them, Explore and the posting draft still work and the sign-in page says accounts aren't available.
- **Session state:** `features/auth/session.ts` subscribes once to `onAuthStateChange` for the app's lifetime and exposes a read-only `currentUser`. This covers restored sessions, token refreshes, expiry and other tabs. No Pinia.
- **Route guard:** only routes with `meta.requiresAuth` (Profile) wait for the stored session to be restored, then send signed-out visitors to `/sign-in?redirect=…`. After signing in, only same-site paths are accepted as the return path. Explore and Post never require an account, and the posting draft is never discarded for being signed out.
- **Sign-up:** with email confirmation on, Supabase returns no session, so the page asks the user to confirm their email instead of treating them as signed in.
- **Not authorization:** the guard only decides which page to show. Access to stored data must be enforced by Row Level Security. Only the publishable key is ever in the browser.
- An account is separate from a donor's public identity: the email is never shown to others, and showing a name is chosen per posting.

## Planned system

```text
Vue SPA (Vercel)
  ├── Supabase Data API / RPC ──> PostgreSQL + PostGIS
  ├── Supabase Auth / Storage
  └── /api/analyze-items ──> vision model (secret key server-side only)
```

## Boundaries

| Layer | Owns | Never owns |
|---|---|---|
| Components | Rendering, events, accessibility | SQL, secrets, authorization |
| Feature data functions | Typed Supabase/RPC calls and mapping | Rendering |
| Pinia (only if needed) | Shared UI state such as filters or the selected pin | Authoritative records |
| PostgreSQL / Supabase | Records, permissions, geo queries, atomic status changes | Presentation |
| AI endpoint | Verifying caller and image, calling the model, validating output | Publishing unreviewed items |

Data flow: component → composable (only when useful) → typed data function → Supabase. No empty service or repository layers.

## Discovery map

- **State:** `ExploreView` owns the selected radius (1,000, 2,500 or 5,000 m, from `discoveryRadius.ts`). It passes the radius to `DashboardHeader` via `v-model` and to `DiscoveryMap` as a prop.
- **Leaflet** is used directly, without a Vue wrapper. Map objects are kept outside Vue reactivity, because proxying them breaks Leaflet's internals.
- **Location:** the native Geolocation API is called once, at low accuracy. Until the browser provides a location, or if it never does, the map shows Mannheim, labelled as a development default. The real fallback behaviour is still undecided.
- **Discovery area:** the radius filters listings; it does not restrict navigation. On load, on a new location and on a radius change, `fitBounds` frames the whole area, which a non-interactive `L.circle` marks. Leaflet's default dragging and zooming are unchanged, and user pans and zooms never trigger a refit.
- **Demo listings:** `sampleListings.ts` returns only postings inside the radius. The map draws one `divIcon` marker per posting, however many items it holds, and reports the number of postings shown, which the header displays.
- **Tiles:** standard OpenStreetMap tiles follow the OSM usage policy (single host, maximum zoom 19, visible attribution). They are fine for development only; a provider for a public demo is still open.

## Planned flows and constraints

- **Taken:** a narrowly scoped atomic database operation moves an item from available to taken, with no giver confirmation. The item leaves available results immediately.
- **Public reads:** other people's postings come only from the `nearby_postings` function, which returns the exact pickup location and optional address but never an owner id, email or hidden name. Owners read their own rows directly under RLS. Postings are created only by a planned `create_posting` function, which inserts a posting and its items in one transaction (see [data model](data-model.md#creating-postings-designed-added-with-publishing)).
- **AI posting:** the photo is uploaded to authorized storage and analysed by the endpoint, which returns structured suggestions. The user edits them, and only confirmed entries are saved.
- **Performance:**
  - fetch only map-card fields for nearby results, with bounded result sizes;
  - debounce search and viewport requests and discard stale responses;
  - add marker clustering or caching only after measuring a real need.
