# Engineering conventions — lightweight, enforced by code review

These are working engineering standards, not requirements to introduce more packages or UI features.

## Vue and TypeScript

- Use Vue 3 SFCs and `<script setup lang="ts">` unless existing repo conventions justify otherwise.
- Use strict TypeScript; model domain distinctions with types/discriminated unions where that prevents mistakes. Avoid `any` and unchecked casts.
- Components own rendering, props, emits, focus/keyboard semantics and accessibility. Share behavior through small composables **only when actually reused or complex enough to warrant extraction**.
- Prefer native semantic controls (buttons, labels, forms) before custom ARIA-heavy widgets. Map interactions must have a usable non-pointer selection path as UI is designed.
- Keep responsive behavior consistent with the approved dashboard layout in `product-requirements.md`: desktop left sidebar and top search/filters; mobile bottom navigation with search directly above it; map filling the remaining space. Further layout changes require agreement.
- Keep DOM order equal to the intended focus order (search, navigation, map); do not reorder focusable regions with CSS alone or `tabindex`.

## Maintainable modules

- Feature-first organization; create only folders needed by the current slice. Cross-feature imports should use a clear public function/export, never deep internal reaching or circular dependencies.
- Place Supabase queries and transport-specific code in typed feature data functions, not scattered across components.
- Keep the database authoritative for saved data; use Pinia only for genuinely shared browser UI state. Local `ref`/`computed` for local UI; don't duplicate each server row into global stores automatically.
- Pure calculations (distance/filter normalization, AI candidate mapping, validation) should be independently testable.
- Favor explicit interfaces and functions over elaborate abstract base classes, service locator patterns, repositories per table, factories and speculative generic components.
- Use small, stable component APIs and clear names. Extract shared UI only for demonstrated reuse, and align with neubii_ui practices where helpful without coupling these repositories prematurely.

## Async and security

- All remote calls must handle pending, success, failure and stale responses appropriately. Don't leave the UI showing taken items after a successful state change.
- Validate server inputs, API responses and image metadata; never trust client-provided owner IDs, coordinates or AI output without necessary checks.
- No service-role keys, secret provider keys or privileged credentials in Vue/client-exposed variables. Use environment values only in the appropriate runtime.
- Enforce donor identity hiding in returned data, not by CSS/`v-if` alone.
- User action may immediately mark an item taken; make the database update atomic, without inventing an owner confirmation workflow.

## Changes and dependencies

- Read existing `package.json` and lockfile first. Respect the existing package manager and conventions; do not switch npm/pnpm/yarn casually.
- Before adding/upgrading packages or substantially changing schema/public API/structure: state the need, alternatives, downsides and impact; obtain owner approval.
- Change only what the requested task needs; avoid drive-by refactors. Explain trade-offs instead of blindly following recipes.
- Do not claim scalability/performance improvements without measurements or clear complexity reasoning.
- Git changes are owner-only; Claude may run read-only status/diff/log.

## Code comments and complexity discipline

- Prefer descriptive names, small functions and readable control flow over explanatory comments.
- Don't comment every function, `ref`, assignment, conditional or straightforward Vue template. Avoid repeated section banners and AI-style narration.
- Add concise comments/JSDoc **only where they explain non-obvious why**: important domain constraints, authorization/security rationale, geographic units, concurrency assumptions, unexpected workarounds or a public API contract that genuinely needs documentation.
- Remove outdated comments when behavior changes. Never insert comments claiming performance, scalability, or correctness without evidence.
- Use direct, boring solutions before creating extra layers, generic components, repositories, factories, adapters, or sophisticated state machinery. Explain and obtain approval for a new abstraction when it has clear value.
- Keep focused commits compiling/running where practical; avoid half-implemented functionality hidden behind unexplained placeholders.

## Owner-controlled Git collaboration

- Owner creates and switches branches, stages files, commits, pushes, opens PRs and merges. Claude must not run Git-mutating commands or add co-author/AI metadata.
- One short-lived branch per **coherent feature or implementation slice**, not one branch per individual helper function.
- Within the branch, owner makes **meaningful atomic commits** when a small part is working/reviewable (e.g., layout, map integration, related tests), not automatically after every function.
- Review changed code and run relevant checks before each commit. Prefer descriptive commit subjects such as `feat: add dashboard sidebar`.
- If retaining intermediate commits on `main` is desired, use GitHub's **Create a merge commit** rather than **Squash and merge**.
- A standalone initial documentation/bootstrap commit on `main` is reasonable when establishing a new empty repository; then work in feature branches. Never ask Claude to operate Git to do it.

## Documentation

Write docs in direct language; update only the relevant section. Keep `CLAUDE.md` short. Don't auto-import all docs. Code is the factual source of implemented behavior; discrepancies between code and requirements must be surfaced, not silently resolved.
