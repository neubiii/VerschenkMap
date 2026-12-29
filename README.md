# VerschenkMap

A map-based web app for finding and sharing free items nearby, inspired by the German practice of *zu verschenken*: leaving usable furniture, books or appliances outside for anyone to take. Unless you happen to walk past at the right time, you never know they're there.

This is a learning and portfolio project, not a public product.

## Features

**Working now**

- Map-centred dashboard: sidebar navigation (Explore, Post, Profile) and a search bar on desktop; a bottom navigation bar with the search directly above it on mobile.
- Interactive Leaflet map with OpenStreetMap tiles, centred on the browser's location when permission is given.
- Distance selector (1 km, 2.5 km or 5 km; 2.5 km by default). The map frames the selected area and shows the published postings inside it, with a count beside the selector. Selecting a marker shows its items, photos, pickup address, age and, if the donor chose, their display name.
- Search by item title or description, case-insensitive, within the postings in the selected area. A posting stays on the map with all its items when any of them matches.
- Collection reports: a signed-in finder reports an item they collected from its map preview, optionally sending the giver a thank-you, and it leaves the map at once. Not offered on your own postings.
- Accounts with email and password (Supabase Auth): sign up, sign in, sign out. The Profile page shows your account and requires signing in; exploring and drafting a posting don't.
- Posted items on the Profile page: your published postings, newest first, with their items, photos, pickup address, publication date and item status. Editing opens a posting in the posting steps, where you can change item titles and descriptions, the pickup pin and address and whether your name is shown, then review and save everything together. In the list you can mark an item as taken, so it leaves the map while staying in your list, or withdraw a posting permanently, which also deletes its photos. Items a finder reported collecting are marked as such, with any thank-you received; you can mark them taken or dismiss a wrong report to put them back on the map.
- Taken items on the Profile page: the individual items you reported collecting from other people's postings. An item leaves this history when its posting is withdrawn or the giver dismisses your report.

- Posting: up to 10 items with optional photos, then a pickup spot chosen on the map or from address suggestions while typing, with an editable address filled in from the pin. Publishing requires signing in, uploads the photos to Supabase Storage and saves the posting in one database transaction; the draft is kept while you sign in. Anonymous by default, or with a display name.

- AI item suggestions: after choosing a group photo (up to 4 MB), a signed-in user can let AI suggest an editable entry for each object in it. A copy of the photo without its metadata is sent to Cloudflare for analysis and isn't stored by VerschenkMap, and suggestions only fill an empty item list.

**Planned**

- Further filters for available items (not yet decided).

## Tech stack

- Vue 3, TypeScript, Vite
- Leaflet with OpenStreetMap tiles
- Lucide icons (`@lucide/vue`)
- Supabase Auth, PostgreSQL/PostGIS and Storage (`@supabase/supabase-js`)
- Geoapify geocoding for the pickup address (plain `fetch`, no client library)
- ESLint and Prettier
- Cloudflare Workers AI for item recognition, called by one server-side TypeScript function (`api/analyze-items.ts`)

## Running locally

Requires Node.js `^22.18.0` or `>=24.12.0` and npm.

```bash
npm install
npm run dev
```

Accounts need a Supabase project, and the pickup-address search needs a Geoapify key; everything else works without them. Copy `.env.example` to `.env.local` and set your project URL and **publishable** key (Project Settings → API Keys). Never put a secret or `service_role` key in a `VITE_` variable: it would end up in the public bundle, so `npm run dev` and `npm run build` refuse to start with one, or with a malformed value. In the Supabase dashboard, under Authentication → URL Configuration, set the Site URL to `http://localhost:5173` and add `http://localhost:5173/**` to the redirect URLs, so email confirmation links return to the app.

For address suggestions when posting, create an API key at [Geoapify](https://myprojects.geoapify.com/) and set it as `VITE_GEOAPIFY_API_KEY`. The key is visible to anyone using the app, so restrict it before use: in the key's settings, add `http://localhost:5173` (and the demo's origin, such as `https://<project>.vercel.app`, if deployed) under **Allowed origins** or **Allowed HTTP referrers**. The CORS setting doesn't protect the key. The free plan allows 3,000 requests a day and requires visible "Powered by Geoapify" and OpenStreetMap attribution, which the posting page shows below the address field. Without the key, the pickup location is chosen on the map and the address typed by hand.

| Command | Purpose |
|---|---|
| `npm run type-check` | TypeScript check with `vue-tsc` |
| `npm run lint` | ESLint with auto-fix |
| `npm run format:check` | Prettier check of `src/` |
| `npm run build` | Type-check and production build |

### AI item recognition endpoint

`npm run dev` also serves `POST /api/analyze-items` (on Vercel it runs as a function from `api/`), which the posting form's "Suggest items" calls. It needs two server-only variables in `.env.local`, without a `VITE_` prefix, so they never reach the browser: `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (a token with Workers AI permission). Restart the dev server after changing them. Any signed-in account can use it, up to 10 analyses a day (UTC), counted in the database, so apply `supabase/migrations/20261221120000_ai_analysis_usage.sql` first. Every request that reaches Cloudflare also counts against the Cloudflare account's shared free daily allocation, which the per-account limit doesn't guarantee against running out. To try it, sign in to the app, copy the `access_token` field from DevTools → Application → Local Storage → `sb-<project-ref>-auth-token` (it expires after about an hour), and send a photo:

```bash
curl -i -X POST http://localhost:5173/api/analyze-items \
  -H "Authorization: Bearer <access_token>" \
  -H "Content-Type: image/jpeg" \
  --data-binary @photo.jpg
```

A JPEG, PNG or WebP photo up to 4 MiB returns `{"items":[{"title":"…","description":"…"}]}`; failures return `{"error":"<code>"}` with the status listed in [Architecture](docs/architecture.md#ai-item-recognition).

## Documentation

- [Architecture](docs/architecture.md): structure, boundaries and key design decisions
- [Data model](docs/data-model.md): current data and the planned database design
