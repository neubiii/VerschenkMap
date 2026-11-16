# Architecture

A feature-based Vue single-page application. A managed Supabase backend and one protected serverless endpoint for AI image analysis are planned. There are no separate services, queues or SSR.

## Current structure

```text
src/
  App.vue                 # renders DashboardLayout
  components/layout/      # DashboardLayout, AppSidebar, DashboardHeader
  features/discovery/     # DiscoveryMap, discoveryRadius
```

Feature folders (`listings/`, `surprise-groups/`, `ai-posting/`, `profiles/`, `thank-you/`) are added when they get real code, and so are Vue Router, Pinia, `api/` and `supabase/migrations/`.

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

- **State:** `DashboardLayout` owns the selected radius (1,000, 2,500 or 5,000 m, from `discoveryRadius.ts`). It passes the radius to `DashboardHeader` via `v-model` and to `DiscoveryMap` as a prop.
- **Leaflet** is used directly, without a Vue wrapper. Map objects are kept outside Vue reactivity, because proxying them breaks Leaflet's internals.
- **Location:** the native Geolocation API is called once, at low accuracy. Until the browser provides a location, or if it never does, the map shows Mannheim, labelled as a development default. The real fallback behaviour is still undecided.
- **Radius limit:** the map view always stays entirely inside the radius circle, with no visible circle drawn. This uses only Leaflet's public API:
  - a `move` handler pulls the view back before the browser paints;
  - zoom is anchored on the view centre, and `minZoom` follows the current centre;
  - tiles are clipped to the circle with CSS `clip-path`;
  - a `ResizeObserver` replaces Leaflet's resize tracking.
- **Limit trade-off:** a rectangular view cannot show the whole circle at once. Areas near the edge appear only after zooming in towards them. An earlier `maxBounds` square was dropped because it left about a third of the circle unreachable.
- **Tiles:** standard OpenStreetMap tiles follow the OSM usage policy (single host, maximum zoom 19, visible attribution). They are fine for development only; a provider for a public demo is still open.

## Planned flows and constraints

- **Taken:** a narrowly scoped atomic database operation moves an item from available to taken, with no giver confirmation. The item leaves available results immediately.
- **Identity:** public queries return only displayable fields. A hidden donor's internal ID or email must never reach the browser (see [data model](data-model.md#security)).
- **AI posting:** the photo is uploaded to authorized storage and analysed by the endpoint, which returns structured suggestions. The user edits them, and only confirmed entries are saved.
- **Performance:**
  - fetch only map-card fields for nearby results, with bounded result sizes;
  - debounce search and viewport requests and discard stale responses;
  - add marker clustering or caching only after measuring a real need.
