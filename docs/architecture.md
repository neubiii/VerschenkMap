# Architecture — proposed engineering baseline

**Status:** Working implementation direction based on the 2026-11-06 discussion; exact schema, UI details and dependencies still need confirmation at the point of implementation. These are engineering boundaries, not added product features.

## Architecture choice

One **feature-based modular Vue single-page application** (SPA), backed by **Supabase** as a managed backend and **one protected TypeScript serverless endpoint** for image analysis. Not microservices; no separate FastAPI/Express service or queues. The goal is maintainability, clean code, reasonable scaling and predictable operation without premature infrastructure.

```text
Browser / Vercel
  Vue 3 + TS + Vite + Vue Router (+ Pinia only where useful)
    discovery       -> Leaflet map + search/filters + selected pin
    listings        -> manual posting, item detail, taken action
    surprise-groups -> count-only group posting and distinct pin
    ai-posting      -> image upload and editable AI suggestions
    profiles        -> profile and public identity presentation
    thank-you       -> optional thanks after a taken action
         |         | \-- HTTPS -> Vercel Function /api/analyze-items
         |                  -> verify session/image access
         |                  -> vision API (secret kept on server)
         |                  -> validated structured suggestions
         |
         +----> Supabase Data API / RPC -> PostgreSQL (+ PostGIS)
         +----> Supabase Auth / Storage
```

## Repository organization — grow only when code exists

```text
src/
  app/          # router, when needed
  components/
    layout/     # dashboard shell: layout grid, sidebar, header
  features/
    discovery/       # map, search, filters, selected listing
    listings/        # item posting/details/status transition UI
    surprise-groups/ # count group posting/marker/filter UI
    ai-posting/      # upload, review proposed items
    profiles/        # identity presentation and account UI
    thank-you/       # message action, not a chat system
  shared/       # genuinely reusable UI, clients, types, helpers
  App.vue
  main.ts
api/
  analyze-items.ts        # protected AI integration, later
supabase/
  migrations/             # SQL migrations, later
docs/
```

**This is an ownership map, not a command to scaffold every directory now.** Create directories and abstractions only when used.

## Responsibility boundaries

| Layer | Owns | Does NOT own |
|---|---|---|
| Vue components | Rendering, events, accessibility | SQL, service secrets, authorization rules |
| Feature composables | Async lifecycle, pending/error state, orchestration | Universal global state by default |
| Pinia if justified | Shared transient UI state (filters, selected pin) | Authoritative database records or secrets |
| Feature data functions | Typed Supabase/RPC requests and mapping | Vue rendering |
| PostgreSQL / Supabase | Persisted records, permissions, geo queries, atomic status updates | UI presentation |
| Serverless AI endpoint | Verify user/image, call model, validate returned shape | Automatically publishing unreviewed items |

**Keep the data flow simple:** component → feature composable (only if useful) → typed data function → Supabase/RPC → UI update. Direct import of a generic SDK client into every component should be avoided; do not create empty 'service/repository' layers for ceremony.

## Key interactions

1. **Map:** browser location with permission → query *available* objects inside about a 5 km radius → display ordinary items and surprise groups as distinct markers → filter/search/selection updates visible results. An actual app must handle permission failure; precise UX pending.
2. **Posting:** collect listing data → authorized image upload if supplied → save item or surprise-group record → map query reflects it. Separate manually entered and AI-derived objects remain discoverable items; don't silently convert to 'one pin per drop'.
3. **AI:** photo → authorized storage → protected Vercel endpoint → vision model structured suggestions → editable Vue form → only user-confirmed entries saved. Separate crops are not approved by default.
4. **Taken:** a narrowly scoped atomic database action transitions an available object to taken → the app removes it from available results immediately → optional thanks. No owner confirmation gate.
5. **Identity:** public queries return displayable fields only. A hidden donor's internal user ID/email must not leak through normal browse payloads.

## Performance decisions

- **Location:** use a PostGIS `geography(Point,4326)` column and GiST index once real database search is implemented; distance measured in meters. Location is central enough to justify the extension, not a new service. In SQL, longitude is X and latitude is Y.
- **Queries:** fetch only map-card fields for nearby results; load extended details on pin selection. Filter on the server if the result set grows; bound result volume and avoid unbounded downloads.
- **UI:** debounce rapid search/viewport requests, discard stale asynchronous results, split route bundles where useful, limit unnecessary marker re-creation. Add clustering **only** if demonstrated necessary and compatible with approved UX.
- **Media:** validate file size/type and request suitably sized image transformations where practical; avoid large images in map previews.
- **Consistency:** PostgreSQL source of truth, atomic available→taken update. No WebSocket infrastructure unless a genuine requirement arises.
- **Measure before tuning:** record actual bundle size, image weight, slow queries and marker rendering performance before adding caches or workers.

## Rejected complexity for now

Microservices, separate service databases, Docker/Kubernetes orchestration, Redis, queues, agent frameworks, separate FastAPI server, Nuxt/SSR and speculative event buses. Revisit only with measured evidence of an independently demanding subsystem or a real requirement.

## Source reading

Supabase PostGIS: https://supabase.com/docs/guides/database/extensions/postgis
Vue state management: https://vuejs.org/guide/scaling-up/state-management
Vercel Functions: https://vercel.com/docs/functions
