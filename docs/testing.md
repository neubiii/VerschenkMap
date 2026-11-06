# Testing and quality gates

## Principle

Test observable behavior and important data boundaries, not framework implementation details. Add tests as features appear; do not scaffold a massive suite before code exists. Report actual commands/results, including any environment limitations.

## Expected test coverage by slice

| Scope | Verification |
|---|---|
| Pure filters / distances | Unit tests for radius interpretation, search normalization, surprise inclusion/exclusion |
| Map and discovery UI | Component/integration checks for pins, selected details, filter changes, failed geolocation/fetch (once UX decided) |
| Posting | Validation for individual items, surprise count-only groups and separate manual items |
| AI review | Mock provider output; test suggestion edits, removals and confirmation before publish; handle malformed responses |
| Taken transition | Database/contract test for atomic available→taken and visibility removal; conflict on repeated transition |
| Identity privacy | API/RLS tests proving hidden donor internal identifiers and private auth fields are not visible through browse/detail requests |
| Thank-you | Only allowed after corresponding collection, routed to giver through safe authorization; no chat assumption |

## Tooling (introduce only when needed/approved)

- Vitest for logic, Vue Test Utils for rendered components.
- Focused end-to-end tests (e.g. Playwright) later for critical workflows; avoid testing paid live AI output in CI.
- SQL/RLS integration tests against a disposable development database once persistence exists.
- Type checking, linting and production build as established in `package.json`; do not invent command names before inspection.

## Review checklist

- Does it match only the specified UX and feature request?
- Does the TypeScript model rule out invalid combinations?
- Are permissions/identity hidden at the data boundary, not only the UI?
- Does a taken item disappear from available results without extra approval?
- Are loading, errors, empty states and keyboard interactions considered?
- Are tests proportional to the change and have they actually run?
- Did the change add dependencies, public contracts or abstractions without approval?
- Did Claude leave all Git mutations to the owner?
