---
inclusion: fileMatch
fileMatchPattern: ["**/*.test.ts", "**/*.test.tsx", "src/core/**", "server/lib/**", "tests/**"]
---
# Razai — Testing Steering

## 1. Projects and commands
- Vitest has three projects (`vitest.config.ts`):
  - `core`: `src/core/**` and `tests/core/**`, Node environment.
  - `server`: `server/**`, `shared/**`, and `tests/deploy/**`, Node environment, with `supertest` and undici `MockAgent`.
  - `ui`: `src/data/**`, `src/features/**`, `src/app/**`, `tests/ui/**`, and `tests/security/**`, jsdom environment with `fake-indexeddb`.
- `npm test` runs every project. Use `npx vitest run --project core` (or `server`, or `ui`) for one project.
- `npm run coverage` measures `src/core/**` and `server/lib/**`.
- The milestone gate is `npm run lint && npm run build && npm test`: 0 failures, 0 skipped tests, `npm audit` at 0 vulnerabilities, and an entry JS chunk under 250 KB gzipped.
- `tests/deploy/**` checks the built `dist/` and `dist-server/`, so it skips until `npm run build` has run. After a build, nothing may skip.

## 2. Correctness properties
- Every property P-01 to P-47 in `design.md` §5 has a test whose title contains `P-xx:` (for example `it('P-11: scheduled plus unscheduled minutes …')`).
  - `tests/core/properties.test.ts` enforces this; a new property in §5 needs a named test.
- Property tests use `fast-check`. Generators must be deterministic: never use `Math.random()` inside them.
- `src/core/**` stays pure: no React, Dexie, DOM, `fetch`, `Date.now()`, `new Date()`, or `Math.random()` (`tests/core/boundary.test.ts`). Pass `now` and `timeZone` in as arguments.

## 3. Coverage rule
- Keep **100% function coverage** for `src/core/**` and `server/lib/**`. Every exported function, and every callback inside one, must run in at least one deterministic test.
- Do not rely on random property inputs to reach a branch; add a fixed example as well (see `src/core/coverage.test.ts`).

## 4. Zero-key and offline
- Every deterministic workflow must pass with `fetch` stubbed to reject and no `secrets` stored (`tests/ui/zeroKey.test.tsx`): Grade Projection, CLI, rebalance, BM25 citations, Blurting, FSRS, Concept Gaps, leisure rules, `.ics`, `.zip`, and JSON backup.
- Each AI-capable feature needs an explicit fallback test:
  - Notebook Chat: "Ranked excerpts (offline)".
  - All four Study Assistant modes: "Offline answer" or "Cached demo response".
  - Audio Overview: no voices.
  - Failed ingests: stored with `status: 'error'` and no segments.
- UI tests seed the Demo Student with `seedDemo()` from `tests/uiHarness.tsx` and await async predicates through `waitFor`.

## 5. Security expectations (`tests/security/**`, `server/lib/*.test.ts`)
- **SSRF:** every new URL-accepting path goes through `validateUrl` / `resolvePublicAddress` / `safeFetch`. Add a blocked case for each new bypass idea (encodings, IPv6 forms, wildcard DNS, redirects).
- **XSS:** rendered Markdown, sources, and assistant text must parse to a DOM with no `script`/`iframe`/`svg`/`style` elements, no `on*` attributes, and only `http(s)`/`#` URLs.
  - Never add `rehype-raw`, `dangerouslySetInnerHTML`, `innerHTML` assignment, or `eval`.
  - Keep `KATEX_OPTIONS.trust === false`.
  - Build links with `safeHref`.
- **Prompt injection:** untrusted text reaches a model only through `fenceUntrusted`, one fence per excerpt. AI output changes IndexedDB only through `applyProposal`, called from the Confirm dialog.
- **Secrets:** test fixtures use obviously fake keys. Key shapes from `tests/security/keyPatterns.ts` must never appear in non-test source, `dist/`, exports, the Activity Log, `localStorage`, or server logs (`X-User-Key`).
