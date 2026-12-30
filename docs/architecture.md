# Architecture

A feature-based Vue single-page application on a managed Supabase backend, with one serverless endpoint for AI item recognition.

```mermaid
flowchart LR
  subgraph Browser
    UI[Vue components] --> Data[Feature data functions]
    UI --> Stores[Pinia: session, draft]
    UI --> Map[Leaflet]
  end
  Data --> Auth[Supabase Auth]
  Data -->|tables and RPC| DB[(PostgreSQL + PostGIS<br/>Row Level Security)]
  Data --> Storage[Supabase Storage]
  Data --> Geo[Geoapify]
  Map --> Tiles[OpenStreetMap tiles]
  Data -->|photo + access token| AI[Vercel function<br/>/api/analyze-items]
  AI -->|verify token| Auth
  AI -->|count usage| DB
  AI --> CF[Cloudflare Workers AI]
```

## Structure

```text
src/
  components/           # layout, tabs and helpers shared by both maps
  features/discovery/   # Explore, details, saved and taken items, collection reports
  features/posting/     # wizard, editor, publishing, own postings, AI suggestions
  features/auth/        # session, sign-in, profile
api/                    # AI endpoint
supabase/               # migrations, Storage bucket, CLI configuration
```

| Layer | Responsibility |
|---|---|
| Components | Rendering, interaction, accessibility; views own the server data they show |
| Feature data functions | Typed Supabase and HTTP calls, mapping, outcomes |
| Pinia stores | Only state shared across views: the session and the posting draft |
| PostgreSQL | Authorization, geo queries, atomic changes |
| AI endpoint | Caller and image checks, usage limit, model call, output validation |

## Key decisions

| Decision | Reason | Trade-off |
|---|---|---|
| Supabase instead of a custom backend | Auth, Storage and PostGIS without running a server | Security depends on RLS and SQL functions |
| Views own server data, no shared cache | Simple data flow | Data is read again after changes |
| Leaflet objects kept outside Vue reactivity | Proxies break Leaflet | One composable has to synchronize the two |
| Plain CSS with shared tokens | No styling dependency | Consistency relies on conventions |
| Explore in the first bundle, other pages lazy | Explore's JavaScript fell from 635 to 531 kB (190 to 162 kB gzip) | A page may fail to load after a new deployment; the browser asks before reloading, since that discards a draft |
| Search in the browser | Immediate results without another query | Covers only the loaded postings, at most 200 |
| Wizard shared by creating and editing, with separate state | One interface, and an edit can't overwrite a draft | Each flow handles its own saving |
| Draft kept in memory | Nothing is stored on the device | Lost on reload |

## Account isolation

- **Enforcement:** the route guard is only navigation. RLS and the database functions decide access.
- **Bound requests:** changes and private reads are tied to the account that started them, and aren't sent while another account, or none, is signed in.
- **Late answers:** an account change resets private views, and answers to earlier reads are ignored.
- **Draft:** a guest's draft goes to the account that signs in next. After that, no other account sees it.

## Changes and consistency

- **Outcomes:** a change counts as successful only when confirmed. If the answer is unclear, the interface says so and reads the data again or offers a safe retry.
- **Refresh:** an answered change makes the affected views read again. A read overtaken by a change is ignored.
- **Pending reports:** the badge updates on navigation, account changes, answered changes and return to the browser tab. There is no polling.

### Publishing and editing

1. Photos are re-encoded in the browser, at most 2,560 px on the longer side. This removes metadata, but nothing visible in the picture.
2. Photos are uploaded to Storage.
3. `create_posting` stores the posting, its items and photo references in one transaction, under an id chosen by the client. Repeating the call creates at most one posting.

- **Giving up a retry:** a user can stop retrying an unclear attempt and edit the draft. Publishing again could then post twice, and the interface says so.
- **Editing:** `update_posting` saves all changes or none. Existing photos can be replaced, a group photo only while no item is taken. Photos and items can't be added or removed, and taken items can't be edited.
- **Replacing photos:** the new photo is uploaded under a new path first. The old one is deleted only once a confirmed answer shows that the posting no longer uses it. After an unclear outcome, saving again reuses the same upload.
- **Withdrawing:** photos are deleted only once the posting is known to be gone.
- **Cleanup is best effort:** uploads aren't part of the transaction, so unused photos can stay in Storage. Nothing removes them automatically.
- **Display name:** a first display name is created in a separate request, so it stays even if publishing or saving then fails.

## Discovery

- The radius decides which postings are read. Panning and zooming never fetch.
- Without a location, the area is centred on Mannheim, labelled as a development default.
- The pin is authoritative; the address is optional text that is never verified against it.
- Saved and taken items show at most the newest 1,000 entries, with the exact total.

## AI item recognition

`POST /api/analyze-items` takes one photo as the raw body and the user's access token, and returns `{ "items": [{ "title", "description" }] }`. In the wizard, suggestions only fill an empty item list. In the editor, they are offered for a new group photo, and fill the existing items in order, never adding or removing any. They aren't available while an item is reported collected, since the report belongs to that item. Both go through the normal review.

| Check, in order | Failures |
|---|---|
| Configuration | `503 not_configured` |
| Access token, verified by Supabase Auth | `401 unauthorized`, `503 auth_unavailable` |
| Body, at most 4 MiB | `413 image_too_large`, `408 upload_timeout`, `400 unreadable_request` |
| JPEG, PNG or WebP by file signature | `415 unsupported_image_type` |
| 10 analyses per account and UTC day | `429 account_quota_exhausted`, `503 usage_unavailable` |
| Model answer | `429 ai_quota_exhausted`, `504 ai_timeout`, `503 ai_unavailable`, `502 ai_malformed_response` |

- **Fails closed:** without a confirmed usage count, the model isn't called. Counted analyses aren't refunded after a failure or cancellation.
- **Untrusted output:** it is parsed, filtered and clipped to the posting limits. There are no automatic retries and no fallback model.
- **Cancellation:** a disconnect stops the current stage and starts no further one. This is unverified on Vercel.
- **Privacy:** the photo goes to Cloudflare and isn't stored by VerschenkMap. Logs contain only statuses, error names and codes.
- **Size:** 4 MiB stays below Vercel's 4.5 MB request limit, so slightly larger photos can be published but not analysed.
- **Shared allocation:** many accounts together can still use up the Cloudflare account's daily allocation.

## Deployment

Target: Vercel with a hosted Supabase project.

| Area | Required |
|---|---|
| Migrations | Apply all of `supabase/migrations/` in order. A file in the repository doesn't prove that it was applied; check with `npx supabase migration list --remote` |
| Storage | `npx supabase seed buckets --remote=<project-ref>`; migrations add only the access policies |
| Auth | Set the Site URL to the deployed address and add it to the redirect URLs; previews match [`https://*-<account-slug>.vercel.app/**`](https://supabase.com/docs/guides/auth/redirect-urls). Public sign-up with email confirmation needs custom SMTP: the [default service](https://supabase.com/docs/guides/auth/auth-smtp) delivers only to the project's team, 2 emails per hour |
| Supabase config | Don't push `supabase/config.jsonc` unchanged; its Auth section holds local defaults |
| Routing | `vercel.json` [rewrites](https://vercel.com/docs/frameworks/frontend/vite) page paths to `index.html`. `/api/` and `/assets/` are excluded, so an unknown endpoint or outdated file returns 404 instead of the page. Not yet confirmed on a deployment |
| Environment | The `VITE_` variables at build time; the two Supabase values and the Cloudflare credentials also at run time |
| Node.js | `engines` also allows Vercel's default, 26. Build and endpoint were checked on 24 and 26 |
| Geoapify | Restrict the key to the demo's origin |
| Cloudflare | Above the [free daily allocation](https://developers.cloudflare.com/workers-ai/platform/pricing/), analyses fail on the free plan and are billed on a paid plan |

What is still open depends on who can sign up:

| Topic | Portfolio demo, accounts created by the owner | Public community service |
|---|---|---|
| Sign-up | Turn it off in Supabase; the app then says that new accounts can't be created | Custom SMTP and protection against automated sign-ups |
| Password reset, account deletion | By the owner in Supabase | Needed in the app |
| Moderation, limits on postings and uploads | Known accounts only; the owner removes content | Needed |
| Map tiles | OpenStreetMap, with [no availability guarantee](https://operations.osmfoundation.org/policies/tiles/) | A tile provider |
| No location | Mannheim, labelled as a development default | Needs a decision |
| Hosting | [Free projects pause](https://supabase.com/docs/guides/platform/free-project-pausing) after a week of low activity | A plan without pausing, and backups |
| [Privacy](data-model.md#privacy) | Only made-up places and harmless photos | Privacy notice and legal review; exact locations are public |
