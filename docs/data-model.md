# Data model and API boundaries — design draft, NOT a migration

**Status:** Draft for review before writing SQL. Do not treat optional fields, authentication UX or table choices as approved product behavior. We are modeling the user's requested functionality, not introducing extra features. Keep migrations separate and versioned when implementation begins.

## Minimum conceptual entities

```text
auth.users 1 ── 0..1 profiles
     |
     └── 0..N listings 1 ─── 0..N thank_you_messages
                                                 └── storage_path -> Supabase Storage object
```

**Working simplification:** one `listings` table supports two types (`item`, `surprise_group`) rather than a new pickup-place/drop abstraction. This respects independently searchable object entries and a separate surprise-group marker. For an AI group photo, multiple item records may reference the **same** stored image. An image relation table is only worth adding if actual use cases require multiple images/metadata/lifecycle management.

### A. `profiles` — public identity fields only

| Candidate column | Purpose |
|---|---|
| `user_id uuid` (PK, FK to managed `auth.users`) | Internal owner identity, if account model chosen |
| `display_name text null` | Name shown only when donor chooses public identity and when one exists |

Do not put emails, authentication tokens, phone numbers, private addresses or sensitive account metadata in public listing responses. Exact login and profile UX are owner decisions.

### B. `listings` — items and surprise groups

| Candidate column | Type / rule | Reason |
|---|---|---|
| `id` | UUID PK | Stable reference for pin, status and thanks |
| `kind` | `item` or `surprise_group` | Different display/filter behavior |
| `owner_id` | UUID FK to `auth.users` **if account model adopted** | Ownership/permissions and thanks routing |
| `title` | Text; required for ordinary item, optional for surprise group | Search/display |
| `description` | Optional text | Giver-provided or AI-suggested details |
| `category` | Optional text or agreed category code | Filtering for described items |
| `surprise_count` | Positive integer for group, null for individual item | Count-only surprise posting |
| `location` | `extensions.geography(Point,4326)` | Geo searches and map pin coordinates |
| `image_path` | Optional Storage object path | Multiple items can reference same source photograph |
| `show_identity` | Boolean | Donor's choice for this listing |
| `status` | `available` or `taken` | Hide taken objects from active map |
| `created_at` | Timestamp with timezone | Record integrity and ordering where needed |
| `taken_at` | Nullable timestamp | Record status transition if needed for thanks/consistency |
| `taken_by` | Nullable UUID, **conditional on account UX** | Optional link to collector; do not require silently |

**Validation constraints proposed:** valid coordinate ranges; `surprise_count > 0` only for surprise groups; ordinary items require a title; `status` restricted to known values; one-time available→taken transition. Do not lock the surprise-group taken semantics without the owner's UX decision.

**Pin semantics:** each individual object is separately addressable and discoverable. Surprise group is its own listing and pin type. Rendering multiple objects with identical coordinates is an open map interaction concern; don't redefine them into one 'drop' to avoid it.

### C. `thank_you_messages` — one-way appreciation

| Candidate column | Purpose |
|---|---|
| `id uuid` | Record ID |
| `listing_id uuid` | Reference to the taken listing |
| `sender_id uuid null` | Sender identity if the approved interaction uses accounts |
| `message text` | Thank-you content (preset vs custom remains open) |
| `created_at timestamptz` | Date sent |

The recipient is derived securely from the listing's owner in the trusted database layer; we need not expose that owner's identifier to the sender. **No conversation threads, chats, read receipts or notifications are proposed.** Decide how a giver views thanks before implementing the UI.

## Data-access contracts (conceptual, no code yet)

| Operation | Inputs | Returns | Backend responsibility |
|---|---|---|---|
| `browseNearby` | lat, lon, radius (initial 5,000 m), search/filter criteria | Safe list of available map records | Geospatial filtering; hide non-public identity and private columns |
| `getListingDetail` | listing id | Safe item/group display fields | Same privacy enforcement |
| `createListing` | validated item/group fields + authorized image path | New listing | Bind owner in trusted context; validate kind/count/location |
| `markTaken` | listing id | Success or conflict | Atomic available→taken; never grant blanket editing rights to visitors |
| `sendThanks` | listing id + text/approved message choice | Created thank-you | Only valid for appropriate taken item; route to giver internally |
| `analyzeItems` | authorized uploaded image reference | Structured candidate item entries | Verify caller/image, validate provider response; do not auto-publish |

### Critical security rule: RLS alone does **not** conceal selected columns

If a browser can `SELECT` full rows from `listings`, an anonymous donor's `owner_id` can still leak even if Vue doesn't display it. **Design the public read boundary first** (for example a narrow, security-reviewed RPC or an appropriately permissioned public projection). Do not grant unconstrained table reads and rely on frontend conditional rendering. Similarly, views may bypass base-table RLS depending on their security mode. Write permissions and SQL explicitly when implementing this.

- Apply RLS and role grants to private tables; validate who can create/edit records.
- Use a narrowly scoped atomic RPC or protected endpoint for visitor's `markTaken`; don't grant generic UPDATE on all listing fields.
- Use storage access policies so a caller can analyze only their authorized image; a service-role key and AI key stay server-side.
- Keep public profile fields separate from auth/provider private details.
- Test anonymous vs logged-in behavior and donor visibility with direct API requests, not just the UI.

## Geographic query plan

On real persistence integration: store geography point, create GiST spatial index, and offer a bounded nearby query with `ST_DWithin` using meters; the original **10 km diameter** becomes **5,000 m radius** when modeled as a circle. Use longitude-then-latitude when constructing a Point. Search/index strategy beyond basic fields should be based on observed needs.

## Unknowns that block *final* schema or policies, not earlier frontend work

1. Account requirements and which interactions allow guest users.
2. Whether one or many photos can attach to an item; whether AI output uses source image or crops.
3. Exact category/filter fields, title requirements and surprise-count handling when items are taken.
4. Thank-you content/recipient viewing UX.
5. Search behavior for count-only surprise groups and other search result semantics.

No executable migration is generated yet because these choices affect constraints, access policies or UX. Once resolved, create an initial SQL migration and accompany it with policy tests.

## Reference

https://supabase.com/docs/guides/database/postgres/row-level-security
https://supabase.com/docs/guides/database/views
https://supabase.com/docs/guides/database/extensions/postgis
https://supabase.com/docs/guides/storage/security/access-control
