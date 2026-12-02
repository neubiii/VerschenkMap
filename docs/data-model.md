# Data model

## Current

No app tables exist yet. Accounts are Supabase Auth users (`auth.users`, email and password), managed by Supabase; the app reads only the signed-in user's own email and creation date. All other data is client-side:

- **Discovery radius:** `1000 | 2500 | 5000` meters, 2,500 by default (`src/features/discovery/discoveryRadius.ts`).
- **Discovery centre:** the browser's location, or a Mannheim development default.
- **Demo listings:** a fixed sample of postings, each with one or more items, placed around the discovery centre (`src/features/discovery/sampleListings.ts`, typed by `listing.ts`). These are not real objects.

## Planned (draft, not a migration)

The tables below are a design draft. Fields, account requirements and policies are not final.

```text
auth.users 1 ── 0..1 profiles
     └── 0..N listings 1 ── 0..N thank_you_messages
```

**`profiles`:** `user_id` (PK, FK to `auth.users`) and `display_name` (nullable). Public identity fields only: no email, phone or address.

**`listings`:** one row per individual item.

| Column | Notes |
|---|---|
| `id` | UUID |
| `owner_id` | FK to `auth.users`; never exposed for hidden donors |
| `title`, `description`, `category` | Title required |
| `location` | `geography(Point, 4326)` with a GiST index |
| `image_path` | Storage path; several AI-identified items may share one photo |
| `show_identity` | Donor's choice per listing |
| `status` | `available` or `taken` |
| `created_at`, `taken_at`, `taken_by` | `taken_by` depends on the account model |

Each individual item is its own listing. Items one poster publishes together at one pickup location form a posting that shares the location, poster and posting time and is drawn as one pin. Listings are never grouped just because they share coordinates or a display name.

**`thank_you_messages`:** `id`, `listing_id`, `sender_id` (nullable), `message` and `created_at`. These are one-way messages. The recipient is derived from the listing owner in the database and is not exposed to the sender.

## Planned operations

| Operation | Backend responsibility |
|---|---|
| `browseNearby(lat, lon, radius, filters)` | Available listings within the radius; only public fields |
| `getListingDetail(id)` | Same privacy rules as `browseNearby` |
| `createListing(fields)` | Set the owner from the session; validate kind, count and location |
| `markTaken(id)` | Atomic available → taken, with a conflict if already taken; no general update rights |
| `sendThanks(id, message)` | Only for taken listings; routed to the giver internally |
| `analyzeItems(imageRef)` | Verify the caller's access to the image; validate model output; never auto-publish |

## Security

- **RLS does not hide columns.** If the browser can `SELECT` whole `listings` rows, a hidden donor's `owner_id` leaks. Public reads must go through a narrow RPC or a correctly permissioned projection. Views can bypass RLS depending on their security mode.
- Visitors mark items taken through a scoped RPC, not a table-wide `UPDATE` grant.
- Storage policies restrict which images a user can analyse. The service-role and AI keys stay server-side.
- Test anonymous and signed-in access with direct API requests, not only through the UI.

## Geo queries

`ST_DWithin` on the geography column, with the radius in meters. This matches the circle the map uses to choose which listings to show. Points are built longitude first.

## Open before the first migration

- Whether publishing, marking taken and thanking require an account. Browsing and drafting don't.
- How postings are stored, for example a `postings` table holding the shared location and poster.
- Photo rules: one or more per item; shared photo or crops for AI items.
- Categories and filter fields.
- Thank-you message format, and how givers see their messages.

## References

- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/database/views
- https://supabase.com/docs/guides/database/extensions/postgis
- https://supabase.com/docs/guides/storage/security/access-control
