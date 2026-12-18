# Data model

## Current

The schema is defined in `supabase/migrations/` (see below). Posting publishes through `create_posting`; Explore reads through `nearby_postings`.

- **Accounts:** Supabase Auth users (`auth.users`, email and password). The app reads only the signed-in user's own email, creation date, profile name and postings.
- **Discovery radius:** `1000 | 2500 | 5000` meters, 2,500 by default (`src/features/discovery/discoveryRadius.ts`).
- **Discovery centre:** the browser's location, or a Mannheim development default.
- **Listings:** Explore's `Posting` and `ListingItem` types (`src/features/discovery/listing.ts`) map the `nearby_postings` rows; photo paths become public URLs of `posting-images`. A missing display name means the posting is anonymous.

## Schema

`20261202120000_create_postings.sql`, plus `posting_photo_references` from `20261209120000_create_posting_function.sql` the `taken` status from `20261217120000_mark_items_taken.sql`, and `update_posting_details` from `20261217130000_update_posting_details.sql`:

```text
auth.users 1 ── 0..1 profiles
     └── 0..N postings 1 ── 1..N posting_items
                   1 ── 0..N posting_photo_references N ── 1 storage.objects
```

**`profiles`:** `user_id` (PK, FK to `auth.users`) and `display_name` (1–50 characters). Only the public name: no email, phone or address. Not created at sign-up; a user adds it when they want their name shown.

**`postings`:** one donor, one pickup location, one map marker.

| Column | Notes |
|---|---|
| `id` | UUID |
| `owner_id` | FK to `auth.users`; never public |
| `pickup_location` | `geography(Point, 4326)` with a GiST index. Exact and public; authoritative for markers and distance. Changed only by `update_posting_details` |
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
| `status` | `available` or `taken` (`20261217120000_mark_items_taken.sql`). Changed only by `mark_item_taken`, from available to taken, never back |

**`posting_photo_references`:** internal, one row per photo a posting uses. `object_id` is the primary key and an FK to `storage.objects (id)` with `on delete restrict`; `posting_id` is an FK to `postings`, deleted with it. Clients have no privileges on it.

The photo approach isn't stored: a group photo sits on the posting, individual photos on items, and without photos the two look the same. Items are never grouped just because they share coordinates or a display name.

## Authorization

- **RLS on all three tables:** a signed-in user reads only their own profile, postings and items. `anon` has no table privileges.
- **Direct writes:** limited to columns the table constraints fully validate.
  - Profiles: insert, update and delete your own.
  - Postings: delete the whole posting with its items. No direct updates.
  - Items: update `title`, `description` and `sort_order`. Not `status`.
- **Posting details:** `update_posting_details(posting_id, pickup_address, show_display_name, latitude, longitude)`, executable only by `authenticated`, is the only way to change a posting's address, name choice and location. It is `security definer` with an empty `search_path` and changes one posting owned by `auth.uid()` in a single update. Both coordinates or neither: neither keeps the location, and given ones must be within ±90 and ±180. Showing the name needs a profile, as in `create_posting`. The address is trimmed, empty becomes `null`, and the table constraints check its length. It returns the stored address and name choice; errors are `42501` not signed in, `22023` invalid input, `23514` an address too long, and `P0002` for a missing posting and another account's alike.
- **Marking taken:** `mark_item_taken(item_id)`, executable only by `authenticated`, is the only status change. It is `security definer` with an empty `search_path`, and changes one item of a posting owned by `auth.uid()` from `available` to `taken` in a single update whose condition includes the expected status. Of concurrent attempts only one succeeds. It returns the item's id; errors are `42501` not signed in, `55000` already taken, and `P0002` for a missing item and another account's alike, so it reveals nothing about others' items.
- **No direct inserts** into `postings` or `posting_items`, and no deleting single items, so a posting always keeps at least one item. Postings are created only by `create_posting`.
- **Public reads:** `nearby_postings(center_lat, center_lng, radius_m)` is the only public read path, for visitors and signed-in users alike.
  - It is a `security definer` function with an empty `search_path`, so its returned columns are the privacy boundary.
  - It is `strict`: missing arguments return nothing, and an out-of-range centre or a radius outside 1–5,000 m is an error.
  - It returns postings within the radius of their exact location, newest first and at most 200.
  - For each posting: id, latitude and longitude, address, creation time, group photo path, the available items as JSON, and the display name only when `show_display_name` is set. It never returns an owner id or email.
  - Postings without an available item are left out.

## Photo storage

One public bucket, `posting-images`, holds group and item photos alike. The bucket is declared in `supabase/config.jsonc` and provisioned with `supabase seed buckets`; its access policies are in `20261208120000_create_posting_images_storage.sql`.

- **Limits:** JPEG, PNG or WebP (the same as `PHOTO_TYPES`), at most 5 MiB (5,242,880 bytes) per file. Storage enforces both, and the photo input rejects other files before they join the draft (`PHOTO_TYPES`, `PHOTO_MAX_BYTES`).
- **Paths:** `<uuid>.<jpg|png|webp>` at the bucket root, enforced by the upload policy. No user id, original file name or folder; the posting's columns say whether a photo is a group or item photo.
- **Reading:** anyone with a photo's public URL can download it, so the app shows photos with `getPublicUrl`. There is no public select policy, so visitors can't list the bucket. Signed-in users can list, copy or download through the API only their own uploads.
- **Writing:** only signed-in users can upload. Only the uploader (`storage.objects.owner_id`) can delete, and not while a posting uses the photo: the foreign key from `posting_photo_references` refuses it for every role, including the dashboard. There is no update policy, so nothing can be overwritten or moved.

**Uploads** (`src/features/posting/publishing.ts`): only when publishing, and only the photos of the active photo approach. Each file is named `${crypto.randomUUID()}.${extension}`, with the extension taken from the MIME type (`image/jpeg` → `jpg`, `image/png` → `png`, `image/webp` → `webp`), uploaded with `upsert: false`, and its name, without the bucket, is the photo path. After a failed publish, the uploads are kept in memory for the next try; any no longer in the draft are deleted then, and all of them when the draft is discarded, best effort. Photos of an attempt whose outcome is unknown are never deleted, since it may still create its posting. They, uploads whose deletion fails, and uploads of an account that is no longer signed in stay unused in the bucket.

**Withdrawal** (`src/features/posting/ownPostings.ts`): the owner deletes the posting, which deletes its photo references, then its photos. Photos are deleted only after the posting's deletion is confirmed; if it isn't, or the photo deletion fails, they stay in the bucket.

## Creating postings

`create_posting(posting_id, latitude, longitude, pickup_address, show_display_name, group_photo_path, items)` returns the posting's id (`20261209130000_create_posting_with_client_id.sql` replaced the version without `posting_id`). The client uploads photos first; uploads aren't part of the transaction, so a failed publish leaves them unused, to retry with or delete.

- **Access:** `security definer` with an empty `search_path`, executable only by `authenticated`. The owner is `auth.uid()`; without a signed-in user it fails.
- **Input:** coordinates within ±90 and ±180. `show_display_name` is required, and `true` needs a profile. `items` is a JSON array of 1 to 10 objects with a string `title` and optional (`null` or missing) string `description` and `photo_path`; other keys are rejected. Text is trimmed and empty optional text becomes `null`; lengths and blanks are checked by the table constraints.
- **Photos:** either one group photo or item photos, never both, and each path only once. Every path must be an object in `posting-images` uploaded by the caller (`owner_id`).
- **Atomic:** the posting, its photo references and its items are inserted in one transaction; any error leaves nothing behind.
- **Idempotent:** the client chooses the posting id, one per publishing attempt. Checks of the input alone run first. Then the posting is inserted with `on conflict (id) do nothing`, which waits for a running request with the same id. If the caller already has a posting with that id, it is returned without comparing content. Another owner's id fails with `23505`. Only after that are the profile and the photos checked, since they can change between requests.
- **Concurrency:** a photo already used by a posting fails the reference's primary key, also when both are published at the same time. A photo deleted concurrently fails its foreign key, or the delete fails instead; never both succeed. Deleting a posting releases its photos for deletion.
- **Errors:** `42501` not signed in; `22023` invalid input; `23503` a photo that isn't, or is no longer, the caller's upload; `23505` a photo already used, or a posting id of another owner; `23514` and `23502` from table constraints.

## Privacy

- **RLS hides rows, not columns.** That's why other people's postings are read only through `nearby_postings`, never from the tables.
- **Public:** the exact pickup point and optional address are public, since finders need them. The donor's account and email never are.
- **Photo paths are public,** so they contain no user id. Photo metadata such as EXIF location is public too unless it is removed before upload.
- **A shown name** is the same on all of that donor's postings, so showing it links them; postings without a name can't be linked.

## Planned

- **Taken by finders:** a finder marking an item taken isn't built; only owners can mark their own items, with `mark_item_taken`.
- **Thank-you messages:** a `thank_you_messages` table (`id`, `posting_item_id`, `sender_id` nullable, `message`, `created_at`). Messages are one-way; the recipient is derived from the posting owner and never exposed to the sender.
- **AI analysis** (`analyzeItems`): verifies access to the image and never auto-publishes.
- **Open:** whether marking taken and thanking require an account; categories and filter fields; further photo rules.

## Geo queries

`ST_DWithin` on the geography column, with the radius in meters. This matches the circle the map uses to choose which listings to show. Points are built longitude first.

## References

- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/database/views
- https://supabase.com/docs/guides/database/extensions/postgis
- https://supabase.com/docs/guides/storage/security/access-control
- https://supabase.com/docs/guides/storage/security/ownership
