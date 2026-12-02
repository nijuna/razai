# Razai — Implementation Tasks

Each task references requirements (`V<version>.<item>`), design sections (`§`), and correctness properties (`P-xx`) from `design.md`. Priority tags: `P0` demo-critical, `P1` expected, `P2` cut first if behind schedule (see design §11).

Rules for every task:

- `src/core/` code ships with its Vitest tests in the same task. A core task is done only when its listed properties pass.
- Core functions take `now` and `timeZone` as parameters and do not import React, Dexie, browser globals, or `Date.now()`.
- The verification gate (`npm run lint && npm test`) runs at the end of each version.

---

## Version 1 — Skeleton, Academic Core & Planner (Day 1, start of Day 2)

- [x] 1. Project scaffold and tooling `P0`
  - [x] 1.1 Initialise Vite + React 19 + TypeScript (strict) + Tailwind CSS v4; add path aliases `@core`, `@data`, `@features`, `@ui`, `@shared`; add `npm run dev`, `dev:server`, `build` (Vite SPA **and** `server/` via `tsc -p server/tsconfig.build.json`, so server compile errors surface immediately; D9), `lint` (`tsc --noEmit` for app, tooling, and server tsconfigs), and `test` (`vitest run`) scripts. _§3.1_
  - [x] 1.2 Configure Vitest projects `core`, `server`, and `ui` (jsdom + `fake-indexeddb`); add `fast-check`. _§12_
  - [x] 1.3 Add the core boundary test that fails on forbidden imports or globals in `src/core/**`. _§12_
  - [x] 1.4 Design tokens (colours, `EB Garamond`/`Newsreader`, `Inter`, `JetBrains Mono` via `@fontsource`) and `src/ui` primitives: Card, Button, Badge, Tabs, Dialog, EmptyState, ErrorBanner. _product.md §3_
  - [x] 1.5 App shell with route-level code splitting for the six modules plus Activity Log and Settings; per-route error boundary; `localStorage` only for the active tab, `workspaceId`, and panel sizes. _§6, §13_

- [x] 2. Domain types and persistence `P0`
  - [x] 2.1 Write `src/core/types.ts` with all entities from §4.2. _§4.2_
  - [x] 2.2 Implement `core/time`: `toDayKey`, `weekDays`, `splitByLocalDay`, and `startOfLocalDay` with tz support; test DST days (P-08 helpers). _§4.1_
  - [x] 2.3 Implement `data/db.ts` (Dexie schema v1), `data/workspace.ts` (`razai-user` / `razai-demo` switch), `navigator.storage.persist()` on first write, and `BroadcastChannel` refresh between tabs; handle blocked upgrades with a banner. _§4.3, C5, C6_
  - [x] 2.4 Add typed repositories and `liveQuery` hooks per entity; keep API keys in a separate `secrets` store. _§4.2_
  - _Requirements: V1.1_

- [x] 3. Grade Projection & What-If (`core/grade`) `P0`
  - [x] 3.1 Implement `projectGrade` with drop-lowest, weight normalisation warning, what-if values, and the target solver. _§5.1_
  - [x] 3.2 Tests: P-01, P-02, P-03 (property), P-04, plus `WEIGHTS_NOT_100` and an infeasible target.
  - _Requirements: V1.2_

- [x] 4. Cognitive Load Index (`core/load`) `P0`
  - [x] 4.1 Implement `computeDailyLoad` and `computeWeekLoad` with constants in `constants.ts`. _§5.2_
  - [x] 4.2 Tests: P-05, P-06 (property), P-08 (DST), the zero-capacity day, and a midnight-spanning block.
  - _Requirements: V1.3_

- [x] 5. EDF Rebalancer + Interleaving (`core/planner`) `P0`
  - [x] 5.1 Implement `rebalance` passes 1 and 2, chunking, `unscheduled` reasons, and `diff` output. _§5.3_
  - [x] 5.2 Implement the interleaving post-pass and the 50-minute split. _§5.3 step 7_
  - [x] 5.3 Tests: P-09 through P-13 (property), P-14 (brute-force comparison on small inputs), and the infeasible-deadline case.
  - _Requirements: V1.3_

- [x] 6. Quick-Add Parser (`core/quickadd`) `P0`
  - [x] 6.1 Implement `parseQuickAdd` with `chrono-node` (`forwardDate`) and course, duration, and weight tokens, returning highlight spans. _§5.4_
  - [x] 6.2 Tests: P-15, P-16, P-17; durations `1h30m` and `1.5h`; an unknown `#tag`.
  - _Requirements: V1.3_

- [x] 7. Demo Student seed `P0`
  - [x] 7.1 Write fixtures (courses, topics, assessments, tasks, notes, transcripts, PDF page text, web article, leisure items, review history, Blurting attempts, cached assistant responses) as a lazily imported JSON chunk. _§9_
  - [x] 7.2 Implement `generateDemoStudent(now, timeZone)` with all dates relative to the anchor week. _§9, C5_
  - [x] 7.3 Add the "Load Demo Student" and "Reset Demo" actions (delete and reseed `razai-demo` in one transaction) and a workspace switcher in Settings.
  - [x] 7.4 Tests: determinism for a fixed `now`; P-07 (Thursday `OVERLOAD`) as the first seed invariant. The remaining seed invariants are added in tasks 17 and 22.
  - _Requirements: V1.1_

- [x] 8. Curriculum & Assessment UI `P0`
  - [x] 8.1 Course list and create/edit forms; syllabus topic checklist with `covered` toggle and keywords.
  - [x] 8.2 Assessment table (weight, due date, score) and the Grade Projection panel with What-If sliders and a target-grade solver showing feasibility.
  - _Requirements: V1.2_

- [x] 9. Academic Planner & Load Balancer UI `P0`
  - [x] 9.1 Week grid with 30-minute snap and a CLI band badge per day (`LIGHT | BALANCED | HIGH | OVERLOAD`).
  - [x] 9.2 Drag-and-drop with `@dnd-kit/core` `P2`; the fallback is an edit dialog with time fields `P0`.
  - [x] 9.3 Quick-add bar with inline token highlighting.
  - [x] 9.4 Rebalance button → diff preview (moved, added, unscheduled with reasons) → Apply / Undo; Interleaved Study Block toggle saved in Settings.
  - [x] 9.5 Per-weekday capacity settings.
  - _Requirements: V1.3_

- [x] 10. Focus Timer + Zeigarnik Hook `P0`
  - [x] 10.1 Implement the `core/planner/focus.ts` state machine based on wall-clock time; tests P-18 and P-19. _§5.5_
  - [x] 10.2 Timer dock with `25/5` and `50/10` presets; the "Next micro-step" one-line prompt on focus end, saved to the `FocusSession`; the last micro-step shows on the next session start.
  - _Requirements: V1.4_

- [x] 11. Markdown + KaTeX Workspace `P0`
  - [x] 11.1 Implement `core/notes` `extractWikilinks` and `resolveLinks`; tests P-22 and code-fence exclusion. _§5.6_
  - [x] 11.2 Note list and a split editor/preview using `react-markdown` + `remark-gfm` + `remark-math` + `rehype-katex` (no `rehype-raw`; KaTeX `trust: false`); wikilinks are clickable, and unresolved links offer "Create note"; backlinks panel.
  - _Requirements: V1.5_

- [x] 12. **Version 1 gate** — run `npm run lint && npm test`; manually walk Demo Student → Curriculum → Planner (rebalance the overloaded Thursday) → Focus Timer → Notes.

---

## Version 2 — Source Notebook, YouTube, Active Recall & Concept Graph (Day 2)

- [x] 13. Stateless server foundation `P0`
  - [x] 13.1 `server/index.ts` `createApp()`: `helmet`, CORS allowlist from `ALLOWED_ORIGINS`, JSON limit, rate limits, a redacting logger, and the structured error handler; `GET /api/health`. _§7.3_
  - [x] 13.2 `shared/api.ts` zod schemas for every route and the `ApiErrorCode` union; `data/api.ts` client returning `Result<T, ApiError>`. _§7.1, §13_
  - [x] 13.3 `server/lib/ssrf.ts` + `safeFetch.ts`: scheme/port/userinfo checks, hostname normalisation, DNS resolution with an all-addresses check, the full IPv4/IPv6 block list including mapped forms and non-decimal literals, pinned-IP connection, manual redirects (max 3, each re-validated), timeout, and size cap. _§7.2, C11_
  - [x] 13.4 Tests: a table of at least 30 blocked/allowed inputs, redirect-to-private with a mocked resolver, oversize response, timeout, and a test that the logger redacts `X-User-Key`.
  - _Requirements: V2.1, V4.2_

- [x] 14. Source ingestion `P0`
  - [x] 14.1 `POST /api/intake/web`: `safeFetch` → `linkedom` → `Readability` → `turndown` → sections; return `READABILITY_EMPTY` when the result is under 200 characters.
  - [x] 14.2 `POST /api/intake/pdf`: `multer` memory storage (15 MB limit), magic-byte check, `pdf-parse` v2 per-page text, and `PDF_NO_TEXT_LAYER` for empty text.
  - [x] 14.3 `POST /api/media/youtube`: URL allowlist and video ID extraction; English-first transcript selection; segments with `startSec`; `YOUTUBE_TRANSCRIPT_UNAVAILABLE` on failure. _C3_
  - [x] 14.4 Route tests with `supertest` and mocked upstreams for every success and error code. Each failure must return the error envelope and never a success built from the bare URL or filename.
  - [x] 14.5 Notebook UI: add source (YouTube / PDF / Web / existing Note) plus "Paste transcript"; a source reader with locators; an error badge for failed sources; a "Server unavailable" state.
  - _Requirements: V2.1_

- [x] 15. Search and Notebook Chat (`core/search`) `P0`
  - [x] 15.1 Implement `tokenize`, `chunk`, `buildIndex`, `search` (BM25), and `formatCitation`. _§5.8_
  - [x] 15.2 Tests: P-26 (property), P-27, P-28, P-29.
  - [x] 15.3 Notebook Chat scoped to the selected sources: the offline "Ranked excerpts" answer with clickable citations that jump to the YouTube timestamp (embedded `youtube-nocookie` player), the PDF page, or the note heading. With a key, the answer is generated from fenced top-k chunks and must cite them (wired up in task 24).
  - _Requirements: V2.2_

- [x] 16. Blurting Mode (`core/recall`) `P0`
  - [x] 16.1 Implement `extractKeyTerms`, `diffRecall` (stems + Levenshtein ≤ 1 for stems of 6+ characters), and `missesToGapSignals`. _§5.9_
  - [x] 16.2 Tests: P-30, P-31, P-32, P-33 (property).
  - [x] 16.3 Blurting UI: hide source → recall textarea → scored diff view (green remembered, red missed); save the `BlurtAttempt`; the event is emitted in task 22.
  - _Requirements: V2.3_

- [x] 17. FSRS Spaced Repetition (`core/notes` cards + `core/fsrs`) `P0`
  - [x] 17.1 Implement `extractCards` for `==cloze==` and `Q::A` with stable IDs; tests P-20 and P-21. _§5.6_
  - [x] 17.2 Implement the `ts-fsrs` adapter (`newCardState`, `review`, `dueCards`, `toReviewTasks`); tests P-23, P-24 (property), P-25. _§5.7, D2_
  - [x] 17.3 Review UI (show front → reveal → rate Again/Hard/Good/Easy) and a due count badge. Review tasks appear in the Planner through rule `notes.cardsToPlanner` (task 22).
  - _Requirements: V2.3_

- [x] 18. Concept Graph & Concept Gaps (`core/graph`) `P0`
  - [x] 18.1 Implement `buildConceptGraph` and `detectConceptGaps` with decay and severity. _§5.10_
  - [x] 18.2 Tests: P-34, P-35, P-36.
  - [x] 18.3 Canvas graph using `d3-force` (lazy-loaded): node types by shape, gap nodes in red, click to open the item, zoom/pan, and a legend. Add a Concept Gaps list to Curriculum course detail.
  - _Requirements: V2.5_

- [x] 19. SQ3R Reader and Feynman Workbench `P1`
  - [x] 19.1 SQ3R five-step stepper per source; Recite reuses Blurting; Review drafts `Q::A` cards from the user's questions. _§6_ `P2`
  - [x] 19.2 Feynman four-step workbench with the deterministic jargon and sentence-length check in `core/recall/feynman.ts`, with tests. _§6_
  - _Requirements: V2.3_

- [x] 20. Audio Overview `P1`
  - [x] 20.1 Deterministic briefing and dialogue script builder in `core/recall/audioScript.ts`, with tests.
  - [x] 20.2 Web Speech playback with voice detection, a two-voice dialogue when two or more voices exist, and a transcript fallback when no voices exist (C14). Dialogue mode `P2`.
  - _Requirements: V2.4_

- [x] 21. **Version 2 gate** — run `npm run lint && npm test`; with the server stopped, confirm the Demo Student Notebook chat, Blurting, Review, and Graph all work.

---

## Version 3 — Cross-Module Chimera, Leisure & Study Assistant (Day 3)

- [x] 22. Cross-module rules and dispatcher `P0`
  - [x] 22.1 Implement `core/rules` types and the rules `leisure.deferOnOverload`, `leisure.protectLiveMatch`, `focus.unlockBreak`, `recall.blurtToGaps`, `recall.lapseToGaps`, `notes.cardsToPlanner`, and `assistant.calibrationToGaps`. _§5.12_
  - [x] 22.2 Implement `core/leisure` `planLeisure` and `breakUnlocks`; tests P-37, P-38, P-39 (integration with `rebalance`). _§5.11_
  - [x] 22.3 Implement the `data/events.ts` dispatcher: snapshot, fixed rule order, idempotency, one Dexie transaction per cascade step, depth limit 3, Activity Log writes, and Undo. _§5.12, C9_
  - [x] 22.4 Tests (`ui` project with `fake-indexeddb`): P-40 (property), P-41, P-42.
  - [x] 22.5 Wire up event emission in Planner, Focus Timer, Blurting, Review, Notes, Leisure, and Assistant.
  - [x] 22.6 Add the remaining seed invariants: a card due today, at least 2 Concept Gaps (one with an assessment due within 14 days), and a deferral entry in the Activity Log after seeding. _§9_
  - _Requirements: V3.2, V2.3, V2.5_

- [x] 23. Leisure & Recovery `P0`
  - [x] 23.1 `GET /api/media/search` for Open Library, iTunes Search, Jikan, and TheSportsDB (keyless), mapped to `RecoveryCandidate`; TMDb only with `X-User-Key` (D6) `P2`; route tests with mocked upstreams.
  - [x] 23.2 Leisure UI: tabs per kind, search, manual add, progress status, a workout log, intensity setting, "Schedule" into the Planner, and "Pin live match".
  - [x] 23.3 Show granted Recovery Breaks in the Focus Timer dock and on the Planner.
  - _Requirements: V3.1, V3.2_

- [x] 24. Study Assistant + Quick Drawer `P0`
  - [x] 24.1 Implement `core/ai`: `fenceUntrusted`, `buildPrompt` per mode, `ScheduleProposalSchema`, and `lookupDemoResponse`; tests P-46 (property) and P-47. _§5.14_
  - [x] 24.2 `POST /api/ai/chat` BYOK proxy for OpenAI, Anthropic, and Gemini with streaming, `AI_KEY_MISSING`, and `AI_PROVIDER_ERROR`; route tests with mocked providers, and a test that the key is not logged. _§8.1_
  - [x] 24.3 Settings: one key per provider stored in `secrets`, a model selector, and "Remove key". Exclude keys from all exports.
  - [x] 24.4 Assistant page and Quick Drawer (`Ctrl+J` with `preventDefault`, plus `Ctrl+Shift+K` and a toolbar button) with four modes; zero-key behaviour per §8.3; a "Cached demo response" label.
  - [x] 24.5 Metacognitive Confidence Calibration: a 1–5 rating before reveal, a right/wrong self-mark, and a calibration chart `P2`. Emits `ConfidenceRecorded`.
  - [x] 24.6 Confirm dialog with a diff for every AI-proposed mutation (schedule, cards, notes); applied changes are logged with `origin: 'ai'` and Undo. _§8.2_
  - _Requirements: V3.3_

- [x] 25. Activity Log and exports `P0`
  - [x] 25.1 Activity Log view: chronological feed, module filter, cause → effect summary, and Undo per entry.
  - [x] 25.2 Implement `core/ical` `toICS`; tests P-43, P-44 (property), P-45 (`ical.js` round-trip). Add a 1-click `.ics` download from the Planner. _§5.13_
  - [x] 25.3 1-click `.zip` Markdown workspace export with `fflate` (notes as `.md` named by slug, plus source transcripts as `.md`), excluding secrets. `P1`
  - [x] 25.4 JSON backup export/import in Settings, excluding secrets. _C6_ `P1`
  - _Requirements: V3.4_

- [x] 26. **Version 3 gate** — run `npm run lint && npm test`; walk the cross-module cascades: overloaded Thursday → film deferred to the weekend; pinned match → study front-loaded; two focus sessions → break unlocked; Blurting miss → Concept Gap; Undo from the Activity Log.

---

## Version 4 — Testing, Verification & Hardening (Day 4 morning)

- [x] 27. Coverage completion `P0`
  - [x] 27.1 Run coverage for `src/core/**` and `server/lib/**`; add tests until every exported function has at least one test and every `P-xx` property in design §5 has a named test.
  - [x] 27.2 Zero-key integration test: stub `fetch` to reject, seed the Demo Student, and run every deterministic entry point listed in design §12.
  - [x] 27.3 Fallback-path tests: Notebook Chat without a key, each Assistant mode without a key, Audio Overview with no voices, and a failed ingest stored with `status: 'error'`.
  - _Requirements: V4.1, V4.3_

- [x] 28. Security audit `P0`
  - [x] 28.1 SSRF: review the block-list table against design §7.2 and add any missing case.
  - [x] 28.2 XSS: confirm there is no `rehype-raw` or `dangerouslySetInnerHTML`, KaTeX `trust: false`, scraped Markdown is rendered only through `react-markdown`, and `javascript:` links are stripped (test with a malicious note fixture).
  - [x] 28.3 Prompt injection: a test that a source containing "ignore previous instructions" and forged delimiters stays inside one fence, and that AI output cannot mutate data without Confirm.
  - [x] 28.4 Secrets: grep the build output and the repository for key patterns; confirm keys are absent from exports, the Activity Log, and server logs.
  - [x] 28.5 CSP and security headers on the static host (design §10).
  - _Requirements: V4.2_

- [x] 29. Offline and resilience check `P1`
  - [x] 29.1 Manual check with DevTools offline and the server stopped: every non-AI module works on the Demo Student and on a user workspace.
  - [x] 29.2 Two-tab check (BroadcastChannel refresh, blocked-upgrade banner) and the quota-exceeded banner (simulated).
  - _Requirements: V4.3_

- [x] 30. **Version 4 gate** — run `npm run lint && npm test` with zero failures and zero skipped P0 tests.

---

## Version 5 — Deployment, Kiro Audit & Submission (Day 4 afternoon)

- [x] 31. Production deployment `P0`
  - [x] 31.1 Deploy the SPA to the static host with SPA fallback and CSP; deploy the server container with `ALLOWED_ORIGINS` and a health check. _§10, D5_
  - [x] 31.2 Check the bundle budget (initial JS < 250 KB gzipped) and lazy chunks.
  - [x] 31.3 Measure cold load → "Load Demo Student" → Planner rendered in under 10 s on a throttled "Fast 4G" profile, with the server asleep.
  - _Requirements: V5.1_

- [x] 32. Submission readiness `P0`
  - [x] 32.1 Clean `.kiro/` (steering, specs, hooks only); confirm `.kiro/` is committed and `LICENSE` is MIT.
  - [x] 32.2 `README.md`: purpose, module overview with the formal names, zero-key judge instructions, architecture diagram, how Kiro specs and steering were used, local setup, test commands, and the security notes.
  - [x] 32.3 A 3-minute demo video script following the cascade walkthrough from the Version 3 gate.
  - _Requirements: V5.2_

- [x] 33. **Version 5 gate** — run `npm run lint && npm test` on the deployed commit; a fresh-browser judge walkthrough on the production URL with no key set.
