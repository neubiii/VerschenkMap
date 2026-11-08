# Product requirements — owner-defined scope

**Authority:** The original owner descriptions (2026-11-05) and the explicit follow-up overriding chat with thank-you-only for now. This is a learning and portfolio project. Do not invent features or change UX without approval. Historical specifications may be kept privately outside the repository; this document is the active requirements reference.

## Problem and purpose

People in Germany leave usable objects outside for free (*zu verschenken*). Others may never see them or may hear about them too late. Build a map-first web app for nearby discovery and simple posting. GitHub source and an optional Vercel demo are intended; public product launch is not the goal.

## Required behavior

| ID | Owner requirement | Notes / limitations |
|---|---|---|
| F-01 | Two primary actions: browse available objects, or post objects being left outside | Simpler than a selling marketplace; no purchase flow |
| F-02 | Dashboard opens with a central map of user's location, with pins within roughly **10 km diameter** | A circular implementation implies **5 km radius**; permission-denied behavior unresolved |
| F-03 | Search and filters, including location-related filtering | Top of the dashboard on desktop; directly above the bottom navigation on mobile. Surprise-group include/exclude filter explicitly required; other filter fields not finalized |
| F-04 | Left sidebar with app features and profile icons/navigation | Bottom navigation bar on mobile with the same Explore, Post and Profile actions. Main map in center; select pin to see object details and location |
| F-05 | Post objects manually and separately, including multiple independently entered items | Exact input fields not yet approved |
| F-06 | Upload **one photograph containing multiple objects**; AI identifies them and suggests individual item details | Owner may revise entries; whether each gets its own photo remains open |
| F-07 | Post a **surprise group** without entering every item, including by supplying only a **total count** | Different map icon; include/exclude filter; hoped-for possible matches to product search must never imply knowledge absent evidence |
| F-08 | Giver chooses to show their identity or hide it from viewers | Does not eliminate internal ownership needed for permissions and thanks |
| F-09 | A person who physically takes an object marks it **taken/owned**; it disappears from available listings/map | **No giver confirmation**; retaining a database record for correctness is allowed |
| F-10 | Finder can optionally send the giver **a thank-you message** after taking an item | **Two-way chat is deferred**, not implemented in this stage |

## Approved dashboard layout

- **Desktop:** left sidebar for Explore, Post and Profile; search and filter area across the top; map in the remaining central area.
- **Mobile:** the same three actions as a bottom navigation bar; the search area directly above it; map filling the remaining screen space.

## High-level flows (no additional steps invented)

- **Discover:** open location-centered map → search/filter or select pin → see item/location → take physically → mark taken → removed from available results → optionally send thanks.
- **Post manually:** choose posting → add item(s) separately → select public identity visibility and location → publish.
- **Post with AI:** upload group photo → AI proposes item entries/details → user reviews/edits → publish individual objects.
- **Surprise group:** choose group posting → supply count (even without individual descriptions) and location → set identity visibility → publish with distinct marker.

## Explicitly out of current scope

Full chat, purchases, payment, reservations, delivery, saved favorites/searches, push alerts, ratings, trust scores, moderation dashboard, auto-expiry, owner approval for taken status, extra browsing modes, offline/PWA support, analytics dashboards or public rollout programs. These are neither implied nor authorized by technical recommendations.

## Open owner decisions — leave open until the relevant UI requires them

1. Login requirements for browsing, posting, marking taken and thanking, including account creation UX.
2. Actual posting form fields and photo rules, including whether manual listings require images.
3. Whether AI items use one shared photograph, user-provided separate images or generated crops.
4. How items at the exact same coordinates appear without changing the individual-item model.
5. Search semantics for count-only surprise groups: the app cannot know whether an unlisted object is present.
6. The full set of non-location filters, message text choice, and donor-facing thanks presentation.
7. What “taken” means for a surprise group containing multiple unspecified objects.

Do not resolve these by guessing. An unresolved later-stage choice should not block unrelated earlier work.
