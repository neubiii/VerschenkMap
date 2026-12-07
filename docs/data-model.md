# Data model

## Current

The schema is defined in `supabase/migrations/` (see below). The frontend doesn't use it yet: Explore still shows demo data, and posting is a local draft only.

- **Accounts:** Supabase Auth users (`auth.users`, email and password). The app reads only the signed-in user's own email and creation date.
- **Discovery radius:** `1000 | 2500 | 5000` meters, 2,500 by default (`src/features/discovery/discoveryRadius.ts`).
- **Discovery centre:** the browser's location, or a Mannheim development default.
- **Demo listings:** a fixed sample of postings, each with one or more items, placed around the discovery centre (`src/features/discovery/sampleListings.ts`, typed by `listing.ts`). These are not real objects.

## Schema

`20261202120000_create_postings.sql`:

```text
auth.users 1 ── 0..1 profiles
     └── 0..N postings 1 ── 1..N posting_items
```

**`profiles`:** `user_id` (PK, FK to `auth.users`) and `display_name` (1–50 characters). Only the public name: no email, phone or address. Not created at sign-up; a user adds it when they want their name shown.

**`postings`:** one donor, one pickup location, one map marker.

| Column | Notes |
|---|---|
| `id` | UUID |
| `owner_id` | FK to `auth.users`; never public |
| `pickup_location` | `geography(Point, 4326)` with a GiST index. Exact and public; authoritative for markers and distance |
| `pickup_address` | Optional text, 1–200 characters. Public; filled in from the pin by reverse geocoding or a chosen address suggestion, editable by the donor, never verified against the pin |
| `group_photo_path` | Optional storage path of one photo showing all items |
| `show_display_name` | Donor's choice per posting; `false` by default |
| `created_at` | Set by the database |

**`posting_items`:** one row per individual item. Owner and location come from its posting.

| Column | Notes |
|---|---|
| `id`, `posting_id` | UUID; FK to `postings`, deleted with it |
| `title` | Required, at most 80 characters, not blank |
| `description` | Optional, at most 500 characters, not blank |
| `photo_path` | Optional storage path; only when the posting has no group photo |
| `sort_order` | The order the donor entered the items |
| `status` | Only `available` for now. `reserved` and `taken` are added with their workflows by replacing `posting_items_status_check` |

The photo approach isn't stored: a group photo sits on the posting, individual photos on items, and without photos the two look the same. Items are never grouped just because they share coordinates or a display name.

## Authorization

- **RLS on all three tables:** a signed-in user reads only their own profile, postings and items. `anon` has no table privileges.
- **Direct writes:** limited to columns the table constraints fully validate.
  - Profiles: insert, update and delete your own.
  - Postings: update `pickup_address` and `show_display_name`, or delete the whole posting with its items.
  - Items: update `title`, `description` and `sort_order`.
- **No direct inserts** into `postings` or `posting_items`, and no deleting single items, so a posting always keeps at least one item.
- **Public reads:** `nearby_postings(center_lat, center_lng, radius_m)` is the only public read path, for visitors and signed-in users alike.
  - It is a `security definer` function with an empty `search_path`, so its returned columns are the privacy boundary.
  - It is `strict`: missing arguments return nothing, and an out-of-range centre or a radius outside 1–5,000 m is an error.
  - It returns postings within the radius of their exact location, newest first and at most 200.
  - For each posting: id, latitude and longitude, address, creation time, group photo path, the available items as JSON, and the display name only when `show_display_name` is set. It never returns an owner id or email.
  - Postings without an available item are left out.

## Creating postings (designed, added with publishing)

A `create_posting` function is added in the same migration as photo storage, so its photo handling is final from the start:

1. The client uploads photos first. Storage policies limit uploads to signed-in users, and paths contain no user id.
2. `create_posting(latitude, longitude, address, show_display_name, group photo, items)` is a `security definer` function, executable only by `authenticated`.
3. It takes the owner from `auth.uid()`, checks coordinate ranges and that there is at least one item. It also checks that a group photo and item photos aren't combined, and that every photo path is an object the caller uploaded.
4. It inserts the posting and all its items in one transaction, so any failure leaves nothing behind.

Because direct inserts stay revoked, it is the only way to create a posting.

## Privacy

- **RLS hides rows, not columns.** That's why other people's postings are read only through `nearby_postings`, never from the tables.
- **Public:** the exact pickup point and optional address are public, since finders need them. The donor's account and email never are.
- **Photo paths are public,** so they must not contain the owner's id.
- **A shown name** is the same on all of that donor's postings, so showing it links them; postings without a name can't be linked.

## Planned

- **Taken:** a scoped atomic RPC changes an item from available to taken, with a conflict if it's already taken. There is no general status update right.
- **Thank-you messages:** a `thank_you_messages` table (`id`, `posting_item_id`, `sender_id` nullable, `message`, `created_at`). Messages are one-way; the recipient is derived from the posting owner and never exposed to the sender.
- **AI analysis** (`analyzeItems`): verifies access to the image and never auto-publishes.
- **Open:** whether marking taken and thanking require an account; categories and filter fields; photo size rules.

## Geo queries

`ST_DWithin` on the geography column, with the radius in meters. This matches the circle the map uses to choose which listings to show. Points are built longitude first.

## References

- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/database/views
- https://supabase.com/docs/guides/database/extensions/postgis
- https://supabase.com/docs/guides/storage/security/access-control
