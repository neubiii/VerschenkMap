# VerschenkMap

A map-based web app for finding and sharing free items nearby, inspired by the German practice of *zu verschenken*: leaving usable furniture, books or appliances outside for anyone to take.

A learning and portfolio project, not a public product.

## Features

- **Explore:** map of free items within 1, 2.5 or 5 km, with search, posting details and photos
- **Post:** guided wizard for up to 10 items, optional photos and a pickup pin with address suggestions
- **AI suggestions:** editable item entries generated from a group photo
- **Saved items:** bookmarked postings, independent of location
- **Collection reports:** "I collected this", with an optional thank-you; the item leaves the map at once
- **Profile:** edit or withdraw postings, mark items as taken, handle reports, and see collected items

Exploring and drafting need no account. The interface is responsive and designed for keyboard use.

## Engineering highlights

- **Authorization in the database:** Row Level Security, with public data exposed only through SQL functions that return selected columns
- **Atomic publishing and editing:** each is one transaction, and publishing can be retried without creating a duplicate
- **Account isolation:** requests are bound to the account that started them, and late answers are discarded
- **Photo privacy:** images are re-encoded in the browser, which removes embedded metadata such as GPS data
- **Protected AI endpoint:** verified callers, daily limit per account, server-only credentials and validated model output

## Tech stack

| Area | Technology |
|---|---|
| Frontend | Vue 3, TypeScript, Vite, Vue Router, Pinia, plain CSS |
| Map | Leaflet, OpenStreetMap tiles, Geoapify geocoding |
| Backend | Supabase Auth and Storage, PostgreSQL with PostGIS |
| AI | Cloudflare Workers AI, called by a TypeScript function for Vercel |
| Tooling | vue-tsc, ESLint, Prettier, Supabase CLI |

## Running locally

Requires npm and Node.js `^22.18.0` or `>=24.12.0`.

```bash
npm install
npm run dev
```

The map and the posting draft work without configuration. For everything else, copy `.env.example` to `.env.local` and restart the dev server after changing it:

| Variable | Needed for |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Postings and accounts |
| `VITE_GEOAPIFY_API_KEY` | Address suggestions |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | AI suggestions (token with Workers AI permission, server-only) |

`VITE_` values end up in the public bundle. Never put a secret or `service_role` key in one, and restrict the Geoapify key to your origin (`http://localhost:5173`) in its settings.

**Supabase setup**

1. Apply the migrations and create the photo bucket (Supabase CLI 3; without `--remote`, commands target a local database):

   ```bash
   npx supabase link --project-ref <project-ref>
   npx supabase db push --remote
   npx supabase seed buckets --remote=<project-ref>
   ```

2. Under Authentication → URL Configuration, set the Site URL to `http://localhost:5173` and add `http://localhost:5173/**` to the redirect URLs.

## Checks

| Command | Purpose |
|---|---|
| `npm run type-check` | TypeScript check |
| `npx eslint .` | Lint (`npm run lint` also applies fixes) |
| `npm run format:check` | Prettier check of `src/` |
| `npm run build` | Type-check and production build |

There is no automated test suite yet. Checked so far:

- **Database:** the SQL checks in `supabase/checks/` pass on a local PostgreSQL 17: 118 for authorization, and 25 concurrency cases with two parallel sessions. Supabase's roles and Storage tables were imitated, and geometry functions simplified.
- **Interface:** main flows in Playwright's Chromium, Firefox and WebKit on Windows, with mocked backend responses.

Not yet checked: these database rules systematically on a hosted project, a deployment, Safari, real phones and screen readers. Automated accessibility scans were run, but WCAG conformance isn't claimed.

## Known limitations

- Explore loads at most the newest 200 postings in an area, and search covers only those.
- There are no real-time updates.
- Pickup locations, addresses and photos are public. Hiding your name doesn't guarantee anonymity.
- Deploying it has [open prerequisites](docs/architecture.md#deployment), more of them for public sign-up than for a small demo.

## Documentation

- [Architecture](docs/architecture.md): structure, design decisions and deployment
- [Data model](docs/data-model.md): schema, authorization, database functions and privacy
