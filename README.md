# VerschenkMap

A map-based web app for finding and sharing free items nearby, inspired by the German practice of *zu verschenken*: leaving usable furniture, books or appliances outside for anyone to take. Unless you happen to walk past at the right time, you never know they're there.

This is a learning and portfolio project, not a public product.

## Features

**Working now**

- Map-centred dashboard: sidebar navigation (Explore, Post, Profile) and a search bar on desktop; a bottom navigation bar with the search directly above it on mobile.
- Interactive Leaflet map with OpenStreetMap tiles, centred on the browser's location when permission is given.
- Distance selector (1 km, 2.5 km or 5 km; 2.5 km by default). The map frames the selected area and shows only the demo listings inside it, with a count beside the selector.
- Accounts with email and password (Supabase Auth): sign up, sign in, sign out. The Profile page shows your account and requires signing in; exploring and posting don't.

Search is visible but not yet functional. Posting builds a local draft only; nothing is published yet.

**Planned**

- Search and filter available items, including by distance.
- Post individual items, or upload one photo and let AI suggest an entry for each object in it.
- Choose whether to show your identity on a post.
- Mark an item as taken so it disappears from the map, and optionally send the giver a thank-you message.

## Tech stack

- Vue 3, TypeScript, Vite
- Leaflet with OpenStreetMap tiles
- Lucide icons (`@lucide/vue`)
- Supabase Auth (`@supabase/supabase-js`)
- ESLint and Prettier
- Planned: Supabase PostgreSQL/PostGIS and Storage, and one server-side TypeScript function for AI image analysis

## Running locally

Requires Node.js `^22.18.0` or `>=24.12.0` and npm.

```bash
npm install
npm run dev
```

Accounts need a Supabase project; everything else works without one. Copy `.env.example` to `.env.local` and set your project URL and **publishable** key (Project Settings → API Keys). Never put a secret or `service_role` key in a `VITE_` variable: it ends up in the public bundle. In the Supabase dashboard, under Authentication → URL Configuration, set the Site URL to `http://localhost:5173` and add `http://localhost:5173/**` to the redirect URLs, so email confirmation links return to the app.

| Command | Purpose |
|---|---|
| `npm run type-check` | TypeScript check with `vue-tsc` |
| `npm run lint` | ESLint with auto-fix |
| `npm run format:check` | Prettier check of `src/` |
| `npm run build` | Type-check and production build |

## Documentation

- [Architecture](docs/architecture.md): structure, boundaries and key design decisions
- [Data model](docs/data-model.md): current data and the planned database design
