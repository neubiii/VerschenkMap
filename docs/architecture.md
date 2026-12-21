# Architecture

A feature-based Vue single-page application on a managed Supabase backend, with one protected serverless endpoint for AI item recognition. There are no separate services, queues or SSR.

## Current structure

```text
src/
  main.ts                 # installs Pinia, starts the auth store, then installs the router
  App.vue                 # renders the current route
  router.ts               # Vue Router: / (Explore), /post, /profile, /sign-in, /sign-up
  supabase.ts             # the Supabase client, from VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY, and accountClient for requests bound to one account
  components/layout/      # DashboardLayout (sidebar + optional header slot), AppSidebar, DashboardHeader
  components/map/         # mapDefaults: OSM tiles and the development fallback centre, shared by both maps
  features/discovery/     # ExploreView, DiscoveryMap, postingPreview (marker and preview content, including reporting an item collected), discoveryRadius, saved postings, listing (posting types and the nearby_postings call), collectionReport (the report_collection call)
  features/posting/       # PostingView and its steps: photo approach, items (with ItemSuggestions and itemSuggestions, the AI suggestion UI and its request), pickup location, review; postingStore (draft and publishing lifecycle); publishing (uploads and create_posting); MyPostings, OwnPostingCard, OwnPostingItem and ownPostings (the signed-in account's postings on Profile: reading, editing, withdrawing, collection reports)
  features/auth/          # authStore (session state), Supabase Auth calls, profile (display name), AuthView (sign in / sign up), ProfileView
api/analyze-items.ts      # Vercel function: AI item recognition (see below); served by a dev-only middleware in vite.config.ts during `npm run dev`
supabase/config.jsonc     # CLI configuration, including the posting-images Storage bucket
supabase/migrations/      # versioned SQL: tables, RLS, the public read function, Storage policies, create_posting (see data model)
```

Each view wraps itself in `DashboardLayout`, so a view's header stays before the navigation in focus order. Further feature folders (such as `thank-you/`) are added when they get real code. Pinia stores live in the feature they belong to; there is no global `stores/` folder.

## Authentication

- **Supabase Auth** with email and password. `supabase.ts` creates the client only when both environment variables are set; without them, Explore and the posting draft still work and the sign-in page says accounts aren't available.
- **Session state:** the `auth` Pinia store (`features/auth/authStore.ts`) subscribes once to `onAuthStateChange` for the app's lifetime and exposes `currentUser` and the `sessionRestored` promise. This covers restored sessions, token refreshes, expiry and other tabs. Only the user is stored, never the session: access tokens stay with Supabase Auth. Only the subscription sets `currentUser`. `main.ts` creates the store after installing Pinia and before the router, so restoring starts before the first navigation. Components read it with `storeToRefs`; the guard and `publishing.ts` call `useAuthStore()` inside functions, never at import time.
- **Route guard:** only routes with `meta.requiresAuth` (Profile) wait for the stored session to be restored, then send signed-out visitors to `/sign-in?redirect=…`. After signing in, only same-site paths are accepted as the return path. Explore and drafting a posting never require an account; publishing does (see [Publishing](#publishing)).
- **Sign-up:** with email confirmation on, Supabase returns no session, so the page asks the user to confirm their email instead of treating them as signed in.
- **Not authorization:** the guard only decides which page to show. Access to stored data must be enforced by Row Level Security. Only the publishable key is ever in the browser.
- An account is separate from a donor's public identity: the email is never shown to others, and showing a name is chosen per posting.

## Planned system

```text
Vue SPA (Vercel)
  ├── Supabase Data API / RPC ──> PostgreSQL + PostGIS
  ├── Supabase Auth / Storage
  └── /api/analyze-items ──> Cloudflare Workers AI (credentials server-side only)
```

## AI item recognition

`POST /api/analyze-items` (`api/analyze-items.ts`) suggests items for one group photo.

- **In the posting form:** `ItemSuggestions.vue` sits in the group-photo section once a photo is chosen. It owns the AI-specific UI: the note that Cloudflare receives the photo (it is saved to Storage only on publishing), a sign-in link for guests that returns to the draft, the 4 MiB check, the "Suggest items" request with its loading, error and cancellation, and its messages. `itemSuggestions.ts` sends the selected `File` itself as the body, with the token from `accessTokenOf` (`supabase.ts`), validates the answer and never throws. The component gets only the photo and whether the draft is empty, and emits the suggestions; it never changes the draft. `PostingForm.vue` checks again that the approach, photo and empty draft (no titles, descriptions or kept item photos) are unchanged, replaces the blank items with `createDraftItem()` entries that stay editable, and moves focus to the first title only if focus was lost with the suggest button. One request runs at a time; a new photo or account, the draft gaining content, or leaving the step aborts it, and its answer is then ignored. Nothing is published or uploaded until the usual review, and failures never block manual posting.

- **Request:** the raw image bytes as the body, with `Authorization: Bearer <Supabase access token>`. The photo goes straight to the model and is never stored, so unpublished photos stay out of Storage.
- **Checks, in order:** configuration (`503 not_configured`); the token, verified by Supabase Auth's `/auth/v1/user` (`401 unauthorized`, `503 auth_unavailable`), so any signed-in account may use it; a body of at most 4 MiB, counted while it is read so a larger one is never buffered whole (`413 image_too_large`; a body that can't be read gives `400 unreadable_request`); JPEG, PNG or WebP by the file's signature, not its Content-Type (`415 unsupported_image_type`); then one analysis is counted against the account's daily limit (`429 account_quota_exhausted`, `503 usage_unavailable`).
- **Model:** `@cf/google/gemma-4-26b-a4b-it`, named in the request body, through Workers AI's OpenAI-compatible `/ai/v1/chat/completions` endpoint with native `fetch`: `response_format: { type: 'json_object' }` with the expected shape described in the prompt, reasoning disabled (`chat_template_kwargs.enable_thinking: false`), `max_completion_tokens: 1500`, no streaming, and a 30 s timeout. The Supabase Auth check has a 10 s timeout. No retries and no fallback model.
- **Output is untrusted:** only `choices[0].message.content` at the response's root is parsed as JSON; reasoning fields are never read. Items without a text title are dropped, text is trimmed and clipped to the posting limits (title 80, description 500 code points), and at most 10 items are kept. The answer is `{ "items": [{ "title", "description" }] }`, possibly empty.
- **Provider failures:** a timeout gives `504 ai_timeout`, the daily free allocation (Workers AI code 3036) `429 ai_quota_exhausted`, any other provider error `503 ai_unavailable`, and output that isn't the expected JSON `502 ai_malformed_response`. Responses never include provider messages, credentials or reasoning; the server log records only statuses and provider error codes.
- **Usage limit:** at most 10 admitted analyses per account per UTC day. This reduces abuse, but doesn't guarantee that Cloudflare's shared free allocation lasts: many accounts together can still use it up. Only requests that reach Cloudflare consume that allocation. Before calling the model, the function calls `consume_ai_analysis` (see [data model](data-model.md#ai-analysis-usage)) through the Data API with the publishable key and the caller's own token; no service-role key. Only a confirmed count admits the request, an integer of 0 to 9 analyses left: an unreachable database, a timeout (10 s) or any other answer refuses it. An admitted analysis counts even if the model then fails or the user cancels; nothing is retried or refunded.
- **Secrets:** `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` have no `VITE_` prefix, so Vite never puts them in the bundle. The function reuses `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, which are public anyway.
- **Size limits:** the 4 MiB AI request limit stays below Vercel's 4.5 MB request body limit; the 5 MiB posting photo limit is unchanged, so photos over 4 MiB can be published but not analysed. Photos aren't shrunk in the browser.
- **Local development:** `vite.config.ts` loads only the four variables the function reads into the dev server's Node process and serves the route there. It applies the same 4 MiB limit while reading, before the function's own checks, so locally an oversized body gets `413` even before authentication.
- **Dependencies:** none beyond Node's built-in `fetch`. The file imports nothing from `src/`, so Vercel can bundle it on its own; its limits repeat those in `postingDraft.ts`.

## Boundaries

| Layer | Owns | Never owns |
|---|---|---|
| Components | Rendering, events, accessibility | SQL, secrets, authorization |
| Feature data functions | Typed Supabase/RPC calls and mapping | Rendering |
| Pinia stores (per feature) | Browser state shared across views: the auth session, the posting draft | Authoritative records, local UI state |
| PostgreSQL / Supabase | Records, permissions, geo queries, atomic status changes | Presentation |
| AI endpoint | Verifying caller and image, counting usage, calling the model, validating output | Publishing unreviewed items |

Data flow: component → composable (only when useful) → typed data function → Supabase. No empty service or repository layers.

## Discovery map

- **State:** `ExploreView` owns the selected radius (1,000, 2,500 or 5,000 m, from `discoveryRadius.ts`) and the search text. It passes both to `DashboardHeader` via `v-model` and to `DiscoveryMap` as props.
- **Leaflet** is used directly, without a Vue wrapper. Map objects are kept outside Vue reactivity, because proxying them breaks Leaflet's internals.
- **Location:** the native Geolocation API is called once, at low accuracy. Until the browser provides a location, or if it never does, the map shows Mannheim, labelled as a development default. If the visitor drags, zooms or pans the map before the location arrives, it isn't used, so it never undoes their navigation. The real fallback behaviour is still undecided.
- **Discovery area:** On load, after obtaining the user's location, and when the radius changes, `fitBounds()` frames the discovery area. The area is visualized using a polygon ring and an outside-shading polygon. Users can pan and zoom freely without changing the discovery centre or triggering another fit.
- **Postings:** `fetchNearbyPostings` (`listing.ts`) calls `nearby_postings` with the discovery centre and radius, so the database does the geographic filtering, and turns photo paths into public Storage URLs. `DiscoveryMap` fetches only from `setDiscoveryArea` (a new location or radius), never on pan or zoom. Each request aborts the previous one, and so does unmounting, so a late response never replaces newer results. Markers are cleared when a request starts. One `divIcon` marker per posting, however many items it holds. No store or cache: the map owns this state.
- **Search:** filters the fetched postings locally, never in the database, so typing sends no request and never moves the map. A posting matches, with all its items, when any item's title or description contains the trimmed text, ignoring case. The search stays active across new results and radius changes. A computed list of matching postings drives both the markers and the emitted count, so the header counts what the map shows; markers are built once per result and only added or removed as the search changes, so a matching marker keeps its open preview.
- **Notices:** beside the location message, for loading, no postings in the area, failure (with "Try again") and a missing Supabase configuration, announced through a status region. While a search is active in a loaded area, the same notice shows how many postings match. That text isn't announced, because it changes with every keystroke; the header's count announces changes in the number of matches.
- **Previews:** built with DOM APIs in `postingPreview.ts`, so user text is never parsed as HTML. The selected preview shows the group photo or item photos, titles, descriptions, age, distance, the pickup address and the display name, or "Offered anonymously". Photos load lazily, only when a preview opens.
- **Reporting collection:** each item in a preview has "I collected this", which opens an inline confirmation with an unchecked "Send the giver a thank-you" checkbox. Signed-out visitors see a sign-in link instead. `collectionReport.ts` calls `report_collection` through `accountClient` as the account signed in when the preview opened. Switching accounts closes the preview, so it never reports as anyone else. A preview reopened while its report is unanswered shows that report and then its outcome, instead of offering it again.
  - **Answers:** only errors known to mean nothing was stored are final. Anything else is unconfirmed and offers "Try again" with the same thanks choice, which is safe because the database keeps one report per item and account. A repeat answer can show that the giver dismissed an earlier report; the item then stays if it is still listed.
  - **Results:** a reported or no longer available item is removed from the loaded results without reading them again, so the map, radius and search stay as they are. The markers, previews and count follow from the results, and a posting without items leaves the map. Items reported while a read is in flight are removed from its results too. If the preview has closed by the time the answer arrives, for example because its posting left the map, the outcome is shown in the map's notices; focus that was in the preview moves to the map.
- **Tiles:** standard OpenStreetMap tiles follow the OSM usage policy (single host, maximum zoom 19, visible attribution). They are fine for development only; a provider for a public demo is still open.

## Pickup location (posting draft)

- **The pin is authoritative** and the only lasting marker. It is set only by a tap, "Place pickup pin at map centre" or choosing an address suggestion; "Move map to my location" and the Mannheim default only move the map. A crosshair marks the map centre only while the map has keyboard focus or the centre button is hovered or focused.
- **One "Pickup address" field** is both the address search and the public address. It is an ARIA combobox: suggestions appear while typing, and only an explicit choice (click, or arrow keys and Enter) moves the pin; typing, leaving the field or Enter without a highlighted suggestion never does. While suggestions are shown or loading, Enter doesn't submit a surrounding form.
- **Geocoding:** `features/posting/geocoding.ts` calls Geoapify's address autocomplete and reverse geocoding with `fetch` and `VITE_GEOAPIFY_API_KEY` (a browser key restricted to the app's origins). Without a key the field is plain text and the pin is set on the map. My postings reuses the same field, without a map, to move a published posting's pin.
- **Requests:** suggestions from 3 characters, after a 300 ms pause, at most 5, restricted to Germany and ranked near the visible map. A reverse lookup runs 500 ms after the pin is set, never on pan or zoom. Each keystroke or new pin aborts the previous request, and late responses are ignored.
- **Address after a map choice:** a found address replaces the field. If none is found, the donor's own text stays (with a prompt to check it), but an address filled in for the old pin is cleared. Typing cancels a pending lookup, so it never overwrites the donor's text.

## Publishing

- **Draft state:** the `posting` Pinia store (`postingStore.ts`) keeps the draft, its step, its owner and the publishing status, with the publish, retry, stop and discard actions, so photos and text survive leaving the page, such as to sign in, and a publish in progress finishes off the page. It is memory only: reloading the tab discards it, and it is reset after publishing. Once its photo approach is chosen, it belongs to the account that started it, or, if a guest started it, to the account that signs in next; before that, it follows whoever is signed in, or no one. Anyone else, another account or a signed-out visitor, sees only a notice and a "Discard draft" button. Discarding also forgets the draft's uploaded photos, deleting those no unresolved attempt uses, best effort. The "published" confirmation is shown only to the account that published, and is replaced by an empty draft when the account changes.
- **Signed out:** the review step links to sign-in with `redirect=/post`, which returns to the review. After confirming an email, the original tab receives the session and returns there too; the confirmation link's own tab starts with an empty draft.
- **Display name:** chosen per posting and anonymous by default. When showing it and the account has no profile, the review step asks for a display name and creates the profile when publishing. An existing profile name is shown, never changed.
- **Sequence** (`publishing.ts`): create the profile if needed → upload the active approach's photos in parallel → call `create_posting` with a new `crypto.randomUUID()` as the posting id. Steps are announced in a status region; errors in an alert, with the draft kept. One publish runs at a time.
- **Unclear outcome:** only success that returns the sent posting id counts as published. Only error codes known to mean nothing was created (sign-in rejected, `create_posting`'s own input, photo and uniqueness errors, a missing function) fail the first call, with the draft kept editable. Any other answer, no answer, or any error on a retry leaves the attempt pending, and its photos are never deleted: the draft is locked, and "Try again" resends the same call with the same id, which the database creates at most once. "Stop trying and edit" ends the wait without claiming that what was sent is cancelled.
- **Account binding:** profile creation, uploads, cleanup and `create_posting` go through `accountClient(userId)` (`supabase.ts`), a client created with the SDK's `accessToken` option. It takes each request's token from the app's session, refreshed as usual, and sends nothing while another account, or none, is signed in. So every request runs as the account that started publishing, or not at all. My postings uses the same client.

## My postings

- **Where:** a "My postings" section on Profile. `MyPostings.vue` loads the list and shows notices; `OwnPostingCard.vue` shows one posting with its withdrawal; `PostingDetailsForm.vue` edits its pickup location, address and name choice; `OwnPostingItem.vue` shows, edits and marks taken one item, and shows and dismisses its collection report.
- **Query:** `fetchOwnPostings` (`ownPostings.ts`) reads `postings` with embedded `posting_items` and their `collection_reports` (named columns, never `reporter_id`) in one request, never `nearby_postings`, so it's independent of location and radius. RLS limits rows to the signed-in account; an explicit `owner_id` filter repeats this so the index is used. Postings newest first, items in `sort_order`. Photo paths become public URLs with Explore's `photoUrl`.
- **Editing:** an item's title and description, and a posting's pickup details, each save separately, so there is no partial "save all". Limits are the posting form's; empty optional text is stored as null. Showing the name without a profile asks for a display name and creates the profile first, as publishing does. Photos can't be changed.
- **Pickup location:** the details form reuses `PickupAddressField.vue` without a map. Choosing a suggestion moves the pin to it when saved; typing only changes the text, and typing after a choice undoes the move. A note always says which will happen and warns when a suggestion is only approximate. "Keep the pin where it is" undoes the choice and restores the saved address. Saving closes the suggestions and cancels their request. Without a Geoapify key, only the text can change. Address, name choice and location are saved together by `update_posting_details` (see [data model](data-model.md#authorization)).
- **Withdrawal:** after an inline confirmation, the posting is deleted directly under RLS; the database deletes its items and photo references with it. Only after the deletion is confirmed are its photos deleted from Storage, which the references prevented until then. A failed photo deletion is reported separately and leaves the posting withdrawn.
- **Marking taken:** an available item's "Mark as taken" asks for an inline confirmation, then calls `mark_item_taken` (see [data model](data-model.md#authorization)). The item is shown as taken only once the call answers with its id; any other answer, including "already taken", is treated as unconfirmed. Taken items stay in the list as read-only records, without Edit or other actions, and so do postings whose items are all taken, labelled as such; Explore drops them on its next successful read, since `nearby_postings` returns only available items. There is no way back to available.
- **Collection reports:** each item shows one of three statuses: Available; Reported collected, while it is available with an active report and so hidden from Explore without the owner's confirmation; or Taken. A reported item shows the report's date, and any item with an active report shows whether the finder sent thanks, which stays after it is marked taken, since marking taken keeps the report. A reported item keeps Edit and Mark as taken and adds "Dismiss report", which asks for an inline confirmation, then calls `dismiss_collection_report` with the report's id. The item is shown as available again only once the call answers that it is listed; any other answer is treated as unconfirmed. Reporters are never shown, and owners see reports only when My postings loads, with no notifications.
- **Confirmed outcomes:** each update or delete returns the changed row, and only exactly one row counts as success; the returned values are then applied to the newest shown data of that posting. Values the table's checks reject change nothing, so the form stays open with an error. Any other answer leaves the outcome unknown: the postings are read again, photos are kept, and a notice says whether that read worked.
- **One change per posting:** while an item save, marking taken, dismissing a report, details save or withdrawal of a posting runs, the card blocks its other saves and the withdrawal, so their answers can't interleave. Other postings stay usable.
- **Account safety:** every read and change goes through `accountClient` with the id of the account the postings were loaded for, so a change started before an account switch is sent as its original account or not at all. The section watches the signed-in account's id; each change, retry or unmount aborts the read in flight and resets to loading first, and late responses are ignored, so one account's postings are never shown to another.
- **Not shown:** the pickup coordinates, because PostgREST returns the `geography` column as WKB; the written address is shown, or a note that there is none.

## Planned flows and constraints

- **Public reads:** other people's postings come only from the `nearby_postings` function, which returns the exact pickup location and optional address but never an owner id, email or hidden name. Owners read their own rows directly under RLS. Postings are created only by the `create_posting` function, which inserts a posting, its items and its photo references in one transaction (see [data model](data-model.md#creating-postings)).
- **Performance:**
  - fetch only map-card fields for nearby results, with bounded result sizes;
  - search within the fetched results locally; discard stale responses;
  - add marker clustering or caching only after measuring a real need.
