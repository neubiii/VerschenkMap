# Data model

PostgreSQL with PostGIS on Supabase. This describes the schema after all files in `supabase/migrations/`; a hosted project may be behind (`npx supabase migration list --remote`).

`supabase/checks/` holds SQL checks of the permissions and of concurrent calls. They write to Storage's metadata directly, so run them only on an isolated, disposable test database, never on one that serves a deployment.

## Schema

```mermaid
erDiagram
  "auth.users" ||--o| profiles : has
  "auth.users" ||--o{ postings : owns
  "auth.users" ||--o{ collection_reports : reports
  "auth.users" ||--o{ saved_postings : saves
  "auth.users" ||--o| ai_analysis_usage : uses
  postings ||--|{ posting_items : contains
  postings ||--o{ saved_postings : "saved as"
  postings ||--o{ posting_photo_references : uses
  "storage.objects" ||--o| posting_photo_references : "referenced by"
  posting_items ||--o{ collection_reports : receives

  profiles {
    uuid user_id PK, FK
    text display_name
  }
  postings {
    uuid id PK
    uuid owner_id FK
    geography pickup_location
    text pickup_address
    text group_photo_path
    boolean show_display_name
    timestamptz created_at
  }
  posting_items {
    uuid id PK
    uuid posting_id FK
    text title
    text description
    text photo_path
    smallint sort_order
    text status
  }
  collection_reports {
    uuid id PK
    uuid item_id FK
    uuid reporter_id FK
    boolean send_thanks
    timestamptz created_at
    timestamptz dismissed_at
  }
  saved_postings {
    uuid user_id PK, FK
    uuid posting_id PK, FK
    timestamptz created_at
  }
  posting_photo_references {
    uuid object_id PK, FK
    uuid posting_id FK
  }
  ai_analysis_usage {
    uuid user_id PK, FK
    date usage_date
    integer analyses
  }
```

| Table | Rules |
|---|---|
| `profiles` | Public name only, 1–50 characters; created when a user first wants it shown |
| `postings` | Exact location (`geography(Point, 4326)`, GiST index) is authoritative. Address is optional, up to 200 characters. Name hidden by default |
| `posting_items` | Title up to 80 characters, description up to 500. `status` goes from `available` to `taken`, never back |
| `collection_reports` | One per finder and item, at most one active (not dismissed) per item. An active report hides the item without changing its `status` |
| `saved_postings` | Bookmark of a whole posting, once per account |
| `posting_photo_references` | Internal. A photo belongs to at most one posting and can't be deleted while in use (`on delete restrict`) |
| `ai_analysis_usage` | Internal. One counter per account, for the current UTC day |

Apart from photos in use, all foreign keys cascade: withdrawing a posting removes its items, reports, bookmarks and photo references, and deleting an account removes its data. Photo files stay in Storage until they are deleted separately.

## Authorization

RLS is enabled on every table. Guests have no table access.

| Data | Read directly | Write directly |
|---|---|---|
| Profile | Own | Insert, update, delete own |
| Postings | Own | Delete own |
| Items | Own | None |
| Collection reports | On own items, without `reporter_id` | None |
| Saved postings | Own | Insert, delete own |
| Photo references, AI usage | None | None |

Everything else goes through functions. They are `security definer` with an empty `search_path` and return only selected columns, because RLS hides rows but not columns. All except `nearby_postings` require a signed-in caller, taken from `auth.uid()`.

| Function | Purpose |
|---|---|
| `nearby_postings(center_lat, center_lng, radius_m)` | Newest 200 postings with listed items (available, no active report), within a radius of up to 5,000 m. The only function guests can call |
| `create_posting(posting_id, latitude, longitude, pickup_address, show_display_name, group_photo_path, items)` | Creates a posting with 1–10 items and either one group photo or item photos |
| `update_posting(posting_id, details, changed_items)` | Changes details, and texts and existing photos of available items. The group photo can be replaced only while no item is taken |
| `mark_item_taken(item_id)` | Marks an own item as taken, permanently |
| `report_collection(item_id, send_thanks)` | Reports someone else's listed item, at most 10 new reports in 24 hours |
| `dismiss_collection_report(report_id)` | Dismisses a report on an own item, which lists the item again unless taken |
| `my_saved_postings()` | The caller's saved postings; unlisted ones return only id and save time |
| `my_collected_items()` | Items the caller reported, without dismissed reports or withdrawn postings |
| `consume_ai_analysis()` | Counts one of 10 daily analyses, for the [AI endpoint](architecture.md#ai-item-recognition) |

| Error | Meaning |
|---|---|
| `42501` | Not signed in |
| `P0002` | Missing, or owned by another account; deliberately the same |
| `22023`, `22P02`, `23502`, `23514` | Invalid input; `23514` also for reporting an own item |
| `23503`, `23505` | Photo missing or not the caller's; photo or posting id already used |
| `55000` | Item already taken or no longer listed, or photo replaced meanwhile |
| `54000` | Rate or usage limit reached |

`20261229130000_retire_separate_posting_updates.sql` removes the direct item updates and `update_posting_details`. Without it, owners can still change the text of taken items through the API.

## Transactions and concurrency

- **Publishing:** posting, items and photo references are stored together or not at all. A repeated call with the same id returns the existing posting without comparing content.
- **Photos:** unique references prevent using a photo twice. If a photo is deleted while it is being published, only one of the two succeeds.
- **Replacing photos:** `update_posting` moves the photo reference in the same transaction as the other changes. The app also names the photo it replaces, so a delayed or parallel save can't overwrite a newer photo; it fails with `55000`. Sending a path the posting already uses there again changes nothing. Replacing a group photo locks all items, so none can be marked as taken meanwhile.
- **Editing:** posting and items are locked first, so an edit and a concurrent "taken" or withdrawal run one after the other. Between two edits of texts, address, pin or name choice, the last write wins without a conflict warning, even if it is an older request that arrived late.
- **Reporting:** a lock per account protects the rate limit, then a lock per item orders reports, "taken" and withdrawal. A retry returns the original report, even after the item was taken or the report dismissed.
- **AI usage:** checking and counting are one statement, so parallel calls can't exceed the limit.

These rely on Read Committed, PostgREST's default for function calls.

## Photo storage

One public bucket, `posting-images`: JPEG, PNG or WebP, at most 5 MiB.

- **Paths:** `<uuid>.<jpg|png|webp>`, without a user id or original file name.
- **Reading:** anyone with the URL can open a photo. Visitors can't list the bucket.
- **Writing:** signed-in users can upload; only the uploader can delete, and only unused photos. Nothing can be overwritten.
- **Leftovers:** uploads of a save with an unknown outcome, uploads whose removal failed, and photos of deleted accounts can remain. A deleted photo may stay in caches for a while.

## Privacy

- **Public:** exact pickup location, address, photos and item texts, since finders need them. Owner ids and emails are never returned.
- **Anonymous postings only hide the name.** A location, address or photo can still identify the donor, and postings at the same place can be linked.
- **Photo metadata** is removed by the app, not by Storage. A direct API upload can still contain it.
- **Reports are anonymous to the owner,** who sees only their time and thank-you, but may recognise the person who came.
- **Saved postings are private;** owners can't see who saved theirs.

## Limitations

- Limits apply per account, so several accounts get several allowances.
- A dismissed finder can't report the same item again. While a report is active, no other finder can report the item.
- Withdrawing a posting removes it from finders' history and frees its reports from the rate limit.
- API responses are capped at 1,000 rows; lists show the exact total.
