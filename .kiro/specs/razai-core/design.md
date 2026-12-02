# Razai — Design

Status: **Locked** (decisions D2, D5, D6, D7, D9 confirmed) · Scope: Versions 1–5 of `requirements.md` · Sprint: 4 days

Requirement references use the form `V<version>.<item>` (e.g. `V1.3` = Version 1, item 3, Academic Planner & Load Balancer).

---

## 1. Overview

Razai is a local-first single-page application. All user data lives in the browser (`IndexedDB`). A thin, stateless Express service exists only for work the browser cannot do itself: cross-origin fetching, HTML/PDF/transcript parsing, metadata search proxies, and an optional BYOK AI proxy.

The codebase has three layers with a strict dependency direction:

```
features/ (React UI)  ──►  data/ (IndexedDB repositories, event bus)  ──►  core/ (pure algorithms)
                                                     │
                                                     └──►  api client  ──►  server/ (stateless Express)
```

- `src/core/` imports nothing from React, the DOM, `IndexedDB`, `fetch`, or `Date.now()`. Every function receives its inputs (including `now` and the time zone) as arguments. This makes every algorithm deterministic and unit-testable under Vitest.
- `src/data/` owns persistence, the demo seed, the cross-module event dispatcher, and the API client.
- `src/features/` owns UI, one folder per formal module name.
- `server/` holds no user data, no sessions, and no database. Its only in-memory state is a rate-limit counter.

### 1.1 Goals

- Every deterministic workflow runs with zero API keys and with the server unreachable, provided the content is already in `IndexedDB` (Demo Student or previously ingested sources).
- "Load Demo Student" produces a fully explorable workspace in under 10 seconds on a cold load, without any server call.
- All algorithms listed in the steering file are in `src/core/` with Vitest tests.

### 1.2 Non-goals (for this sprint)

- Accounts, sync, or any cloud database.
- Collaborative editing or multi-device merge.
- Mobile-native packaging. The layout must remain usable at tablet width; phone width is best-effort.
- OCR for scanned PDFs. Image-only PDFs return `PDF_NO_TEXT_LAYER`.

---

## 2. Requirements critique and resolutions

These are gaps found in `requirements.md`. Each has a resolution that this design adopts. Items marked **Confirmed** were accepted by the owner; see §14.

| # | Gap | Resolution in this design |
|---|-----|---------------------------|
| C1 | Versions 1–3 are more than 4 days of work, and Version 4 places testing at the end. | Tasks carry priority tags `P0` (demo-critical), `P1` (expected), `P2` (cut first). Tests are written with each `src/core/` module; Version 4 only closes coverage gaps and runs the audit. See §11. |
| C2 | Requirements have no acceptance criteria, so "done" is undefined for CLI bands, rebalancer output, and Blurting scores. | §5 defines formulas, constants, and correctness properties. Tasks reference those properties as their test targets. |
| C3 | YouTube blocks or rate-limits transcript requests from datacenter IPs, so live extraction on a hosted server will fail intermittently. | Demo Student transcripts are bundled as fixtures. Live extraction returns `YOUTUBE_TRANSCRIPT_UNAVAILABLE` on failure, and the UI offers "Paste transcript" as a manual path. No fake content is produced. |
| C4 | TMDb requires an API key, which conflicts with the zero-key guarantee. **Confirmed (D6)** | TMDb is optional and BYOK-only, configured in Settings. Films/Series search falls back to manual entry. Open Library, iTunes Search, Jikan, and TheSportsDB (public test key `123`) are keyless. Demo Student leisure items are bundled fixtures. |
| C5 | Demo seed collisions: what happens if a user with real data clicks "Load Demo Student"? Fixed demo dates would also put the overloaded Thursday in the past. | Demo data lives in a separate `IndexedDB` database (`razai-demo`) from user data (`razai-user`). A workspace switcher selects one. "Reset Demo" deletes and reseeds only `razai-demo`. All seed dates are computed relative to the current week, so the overloaded day is always the Thursday of the current week (or next week if today is Friday or later). |
| C6 | `IndexedDB` failure modes are not addressed: schema upgrades, storage eviction (Safari evicts after 7 days without interaction), private-mode quota, and two tabs open at once. | Versioned Dexie schema with explicit upgrade functions; `navigator.storage.persist()` requested on first write; JSON backup export/import in Settings; `BroadcastChannel` notifies other tabs to refresh live queries; a blocked upgrade shows a "Close other Razai tabs" banner. |
| C7 | CLI thresholds, the `!1-3` token's meaning, and daily capacity are unspecified. | `!1-3` is a cognitive-weight token (1 = routine, 3 = demanding). The CLI formula and band thresholds are in §5.2, as named constants. Daily capacity defaults to 6 focused hours and is user-editable per weekday. |
| C8 | The EDF rebalancer has no defined behaviour when work cannot fit before a deadline, or for fixed events. | Pinned blocks (classes, exams, pinned sports matches) are never moved. Infeasible tasks are returned in `unscheduled[]` with reason `DEADLINE_INFEASIBLE`. The rebalancer only returns a proposal plus a diff. Nothing is written until the user clicks Apply, and Apply can be undone. |
| C9 | Cross-module cascades can loop (deferral → load change → rebalance → deferral…). | Rules are pure functions `(event, snapshot) → effects[]`. The dispatcher enforces a maximum cascade depth of 3 and de-duplicates effects by an idempotency key. Every effect is written to the Activity Log with an Undo handle. |
| C10 | "Automatically defers leisure" vs. the requirement for user confirmation of mutations. | The confirmation invariant applies to **AI-proposed** mutations. Deterministic rule effects apply automatically, appear in the Activity Log, and are undoable. AI-proposed changes always go through a confirm dialog. |
| C11 | SSRF guard as written (string match on IP ranges) is bypassable through DNS rebinding, redirects, IPv4-mapped IPv6, decimal/octal IPs, `0.0.0.0`, CGNAT, and ULA ranges. | §7.2: resolve DNS, check every resolved address against a full block list, connect to the vetted IP, re-validate on every redirect (max 3), and enforce size and time limits. |
| C12 | Zero-key Study Assistant: pre-cached responses only cover prompts the judge happens to pick. | Each mode has a deterministic offline behaviour (§8.3). Demo Student shows suggested prompts that map to cached responses. Free-text prompts without a key get the deterministic path plus a one-line note that a key enables generated answers. |
| C13 | `Ctrl+J` opens the downloads panel in Chrome and Firefox. | The handler calls `preventDefault()` (works in Chrome and Firefox for `Ctrl+J`). `Ctrl+Shift+K` is a secondary binding, and a toolbar button always works. |
| C14 | Web Speech voices vary widely; Firefox on Linux often has none. | Audio Overview detects available voices. If there are none, it shows the script as a readable transcript with a status message. The two-voice dialogue uses two distinct voices when at least two exist, otherwise one voice with speaker labels. |
| C15 | The <10s boot target is at risk from KaTeX, the graph, PDF, and `chrono-node` bundle sizes, and from free-tier server cold starts. | Route-level code splitting; demo boot makes no server call; the SPA is served from a static CDN. A Lighthouse/size check is part of Version 5. |
| C16 | Hosting topology is not stated. **Confirmed (D5)** | SPA on a static host (Cloudflare Pages / Netlify / Vercel). Express on a container host (Render / Fly / Railway). CORS allowlist contains only the SPA origin. See §10. |
| C17 | FSRS: write it from scratch or use a library. **Confirmed (D2)** | `src/core/fsrs/` wraps `ts-fsrs` (pure TypeScript, MIT, FSRS-5 defaults) behind a Razai-owned interface, with Vitest tests on the adapter and on the integration with the planner. Writing FSRS from scratch is a day-long correctness risk with no demo payoff. |
| C18 | Time zones and DST affect CLI day buckets and `.ics` output. | Core functions take an explicit IANA time zone. Day keys are local `YYYY-MM-DD`. Instants are stored as ISO-8601 UTC. `.ics` uses UTC (`...Z`) for `DTSTART`/`DTEND`. |

---

## 3. Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[features/* React 19] --> Hooks[data/hooks liveQuery]
    Hooks --> Repo[data/repositories]
    Repo --> IDB[(IndexedDB razai-user / razai-demo)]
    UI --> Bus[data/events dispatcher]
    Bus --> Rules[core/rules]
    Bus --> Repo
    UI --> Core[core/* pure algorithms]
    UI --> Api[data/api client]
    UI --> AI[data/ai provider adapter]
  end
  Api -->|HTTPS JSON| Server
  AI -->|BYOK, optional| Server
  subgraph Server[server/ stateless Express]
    Intake[routes/intake.ts] --> SafeFetch[lib/safeFetch + ssrf]
    Media[routes/media.ts] --> SafeFetch
    AIR[routes/ai.ts proxy]
  end
  SafeFetch --> Internet((Public web))
  AIR --> LLM((LLM provider))
```

### 3.1 Repository layout

```
razai/
├─ src/
│  ├─ core/                 # pure, framework-free; *.test.ts beside each module
│  │  ├─ time/              # day keys, week ranges, tz-aware helpers
│  │  ├─ grade/             # Grade Projection & What-If
│  │  ├─ load/              # Cognitive Load Index
│  │  ├─ planner/           # EDF rebalancer, interleaving, focus-session math
│  │  ├─ quickadd/          # natural-language quick-add parser (chrono-node)
│  │  ├─ notes/             # wikilinks, headings, card extraction (==cloze==, Q::A)
│  │  ├─ fsrs/              # ts-fsrs adapter
│  │  ├─ search/            # tokenizer, stemmer, chunker, BM25, citations
│  │  ├─ recall/            # Blurting diff, Feynman/SQ3R step validators
│  │  ├─ graph/             # concept graph builder, Concept Gap detection
│  │  ├─ leisure/           # load-aware leisure scheduling, break unlocks
│  │  ├─ rules/             # cross-module rules: (event, snapshot) → effects
│  │  ├─ ical/              # RFC 5545 serializer
│  │  ├─ ai/                # prompt fencing, structured-output schemas, demo cache lookup
│  │  └─ types.ts           # domain types shared across core/data/features
│  ├─ data/
│  │  ├─ db.ts              # Dexie schema + migrations
│  │  ├─ workspace.ts       # user/demo database selection
│  │  ├─ repositories/      # typed CRUD per entity
│  │  ├─ events.ts          # dispatcher, cascade guard, activity log writer, undo
│  │  ├─ seed/              # Demo Student generator + bundled fixtures
│  │  ├─ export/            # .ics download, .zip Markdown export, JSON backup
│  │  ├─ api.ts             # typed client for server/ with structured errors
│  │  └─ ai/                # provider adapters, demo responses
│  ├─ features/
│  │  ├─ curriculum/        # Curriculum & Assessment
│  │  ├─ planner/           # Academic Planner & Load Balancer (+ Focus Timer)
│  │  ├─ notebook/          # Source Notebook & Recall Lab
│  │  ├─ knowledge/         # Knowledge Repository & Concept Graph
│  │  ├─ leisure/           # Leisure & Recovery
│  │  ├─ assistant/         # Study Assistant + Quick Drawer
│  │  ├─ activity/          # Cross-Module Activity Log
│  │  └─ settings/          # keys, capacity, backup, workspace switch
│  ├─ ui/                   # design-system primitives (Card, Button, Badge, Tabs, Dialog)
│  └─ app/                  # shell, router, providers, keyboard shortcuts
├─ shared/
│  └─ api.ts                # zod schemas + types for server request/response contracts
├─ server/
│  ├─ index.ts              # app factory, helmet, CORS allowlist, rate limit, error handler
│  ├─ routes/intake.ts      # web + pdf
│  ├─ routes/media.ts       # youtube transcript + leisure metadata search
│  ├─ routes/ai.ts          # optional BYOK proxy
│  └─ lib/                  # ssrf.ts, safeFetch.ts, errors.ts, limits.ts (+ tests)
├─ vitest.config.ts         # projects: core (node), server (node), ui (jsdom, minimal)
└─ package.json             # single package; scripts: dev, dev:server, build (SPA + server), lint, test
```

A single `package.json` keeps tooling simple. `tsconfig` path aliases: `@core/*`, `@data/*`, `@shared/*`. An ESLint `no-restricted-imports` rule (or a Vitest test that scans imports) enforces that `src/core/**` does not import `react`, `dexie`, `@data/*`, `@features/*`, or browser globals.

### 3.2 Key libraries

| Concern | Library | Reason |
|---|---|---|
| IndexedDB | `dexie` + `dexie-react-hooks` | Versioned schema, transactions, `liveQuery` for reactive UI. |
| Validation | `zod` | Shared request/response schemas; validates AI structured output. |
| Dates | `chrono-node`, `date-fns` + `date-fns-tz` | Quick-add parsing; tz-aware day bucketing. |
| FSRS | `ts-fsrs` | Behind `core/fsrs` adapter (C17). |
| Drag and drop | `@dnd-kit/core` | Accessible, React 19 compatible. |
| Graph | `d3-force` + `<canvas>` | Small, no React wrapper lock-in. |
| Zip | `fflate` | Small, synchronous or streaming. |
| Markdown | `react-markdown`, `remark-gfm`, `remark-math`, `rehype-katex` | From steering. No `rehype-raw`. |
| Server | `express`, `helmet`, `cors`, `express-rate-limit`, `multer` (memory, size-capped), `@mozilla/readability`, `linkedom`, `turndown`, `pdf-parse` v2, a YouTube transcript library | From steering. |
| Testing | `vitest`, `fast-check`, `supertest` | Unit, property, and route tests. |

---

## 4. Data model

### 4.1 Conventions

- IDs: `crypto.randomUUID()` for user-created entities. Derived entities (cards, chunks) use a stable content hash so re-parsing preserves review state.
- Instants: ISO-8601 UTC strings (`2026-10-29T14:00:00.000Z`).
- Local days: `DayKey = 'YYYY-MM-DD'` in the workspace time zone (`settings.timeZone`, default from `Intl.DateTimeFormat().resolvedOptions().timeZone`).
- Every entity has `createdAt` and `updatedAt`.

### 4.2 Entities (`src/core/types.ts`)

```ts
type ID = string; type ISO = string; type DayKey = string;
type CognitiveWeight = 1 | 2 | 3;

interface Course { id: ID; code: string; title: string; color: string; credits: number;
  targetPct?: number; gradeScale: GradeBand[] }                 // e.g. A ≥ 90
interface SyllabusTopic { id: ID; courseId: ID; title: string; order: number;
  covered: boolean; keywords: string[] }
interface Assessment { id: ID; courseId: ID; title: string; category: string;
  weightPct: number; dueAt?: ISO; scorePct?: number;               // undefined = ungraded
  whatIfPct?: number; dropLowestInCategory?: number; topicIds: ID[] }

interface Task { id: ID; courseId?: ID; title: string; durationMin: number;
  weight: CognitiveWeight; deadline?: ISO; earliestStart?: ISO;
  splittable: boolean; status: 'todo' | 'done'; source: 'manual' | 'quickadd' | 'fsrs' | 'ai' }
interface Block { id: ID; kind: 'study' | 'class' | 'exam' | 'leisure' | 'review' | 'break';
  start: ISO; end: ISO; taskId?: ID; recoveryItemId?: ID; courseId?: ID;
  pinned: boolean; origin: 'user' | 'rebalancer' | 'rule' | 'ai' }

interface FocusSession { id: ID; blockId?: ID; plannedMin: 25 | 50; breakMin: 5 | 10;
  startedAt: ISO; endedAt?: ISO; completed: boolean; nextMicroStep?: string }

interface Note { id: ID; title: string; body: string; courseId?: ID; topicIds: ID[] }
interface Source { id: ID; kind: 'youtube' | 'pdf' | 'web' | 'note'; title: string;
  url?: string; courseId?: ID; status: 'ready' | 'error'; error?: ApiErrorCode;
  segments: SourceSegment[] }                                    // stored in separate table
interface SourceSegment { sourceId: ID; idx: number; text: string;
  locator: { kind: 'time'; startSec: number } | { kind: 'page'; page: number }
         | { kind: 'section'; heading: string } }
interface Chunk { id: string; sourceId: ID; text: string; locator: SourceSegment['locator'];
  tokens: string[] }                                              // index rebuilt on change

interface Card { id: string; noteId: ID; kind: 'cloze' | 'basic'; front: string; back: string;
  fsrs: FsrsState; topicIds: ID[] }
interface ReviewLog { id: ID; cardId: string; rating: 1 | 2 | 3 | 4; reviewedAt: ISO }
interface BlurtAttempt { id: ID; sourceId: ID; topicIds: ID[]; recallText: string;
  remembered: string[]; missed: string[]; score: number; at: ISO }
interface ConceptGapSignal { topicId: ID; kind: 'blurt_miss' | 'low_confidence' | 'card_lapse';
  strength: number; at: ISO }

type RecoveryKind = 'film' | 'series' | 'book' | 'podcast' | 'sport' | 'workout' | 'game' | 'anime';
interface RecoveryItem { id: ID; kind: RecoveryKind; title: string; externalId?: string;
  provider?: 'tmdb' | 'openlibrary' | 'itunes' | 'thesportsdb' | 'jikan' | 'manual';
  intensity: 'light' | 'heavy'; durationMin?: number; liveAt?: ISO; pinned: boolean;
  status: 'planned' | 'in_progress' | 'done'; progress?: string }

interface ActivityEntry { id: ID; at: ISO; cause: DomainEvent['type']; rule: string;
  summary: string; effects: Effect[]; undo?: Effect[]; undone: boolean; depth: number }
interface AssistantTurn { id: ID; mode: AssistantMode; prompt: string; response: string;
  confidence?: 1 | 2 | 3 | 4 | 5; correct?: boolean; topicIds: ID[]; at: ISO; cached: boolean }
interface Settings { timeZone: string; capacityMinByWeekday: number[];   // [Sun..Sat]
  focusPreset: '25/5' | '50/10'; interleave: boolean;
  aiProvider?: 'openai' | 'anthropic' | 'gemini'; aiModel?: string }
```

API keys are **not** in the `Settings` table. They live in a separate `secrets` object store (one key per provider), are never included in JSON backup or `.zip` export, and are never written to the Activity Log.

### 4.3 Dexie schema (v1)

```ts
db.version(1).stores({
  courses: 'id', topics: 'id, courseId', assessments: 'id, courseId, dueAt',
  tasks: 'id, courseId, deadline, status', blocks: 'id, start, kind, taskId, recoveryItemId',
  focusSessions: 'id, startedAt', notes: 'id, title, courseId', sources: 'id, kind, courseId',
  segments: '[sourceId+idx], sourceId', cards: 'id, noteId, fsrs.due',
  reviews: 'id, cardId, reviewedAt', blurts: 'id, sourceId, at', gapSignals: '++seq, topicId',
  recovery: 'id, kind, liveAt, status', activity: 'id, at', assistant: 'id, at',
  settings: 'id', secrets: 'provider', meta: 'key'      // meta: schemaVersion, seededAt
});
```

The BM25 index is not persisted. It is built in memory from `segments` on first Notebook use (Demo Student: ~200 chunks, <50 ms) and rebuilt for a source when that source changes.

---

## 5. Core algorithms (`src/core/`)

Every function is pure. Each section lists the signature, the algorithm, edge cases, and the **correctness properties** that tests must assert (`P-xx`). Property tests use `fast-check` where marked ⚡.

### 5.1 Grade Projection & What-If (`core/grade`) — V1.2

```ts
projectGrade(assessments: Assessment[], scale: GradeBand[], opts?: { targetPct?: number }): GradeProjection
// → { currentPct, projectedPct, gradedWeight, remainingWeight, letter,
//     requiredOnRemainingPct?: number, feasible: boolean, warnings: GradeWarning[] }
```

1. Apply `dropLowestInCategory`: within each category, drop the N lowest graded items (ungraded items are never dropped).
2. `W = Σ weightPct` over kept items. If `W ≠ 100` (±0.01), emit `WEIGHTS_NOT_100` and normalise by `W`.
3. `currentPct = Σ(w·score) / Σ w` over graded items; `null` if none are graded.
4. `projectedPct` uses `scorePct ?? whatIfPct ?? currentPct` for each item.
5. If a target is given: `required = (target·W − Σ graded w·score − Σ whatIf w·whatIf) / W_remainingUnassumed`. `feasible = 0 ≤ required ≤ 100`. If no weight remains, `required` is undefined and `feasible = currentPct ≥ target`.

Properties: **P-01** scores all equal to x ⇒ `currentPct = projectedPct = x` ⚡. **P-02** raising any single score never lowers `projectedPct` ⚡. **P-03** if the remaining items score exactly `required`, the result equals the target (±0.01) ⚡. **P-04** empty list ⇒ `currentPct = null`, no throw.

### 5.2 Cognitive Load Index (`core/load`) — V1.3

```ts
computeDailyLoad(input: { day: DayKey; blocks: Block[]; tasks: Map<ID, Task>;
  assessments: Assessment[]; capacityMin: number; timeZone: string }): DailyLoad
// → { day, score, ratio, band: 'LIGHT'|'BALANCED'|'HIGH'|'OVERLOAD', breakdown }
computeWeekLoad(...): DailyLoad[]
```

```
effort    = Σ over study/review/class/exam blocks on day:  hours(block) × W[weight]
            W = {1: 1.0, 2: 1.5, 3: 2.0}; class = 1.0; exam = 2.5; leisure/break = 0
pressure  = Σ over assessments due in (day, day+7]: (weightPct / 100) × (1 − daysUntil/7) × PRESSURE_H
            PRESSURE_H = 3   (a 30% exam due tomorrow adds ~0.77 h-equivalent)
switching = max(0, distinctCourses − 2) × 0.25
score     = effort + pressure + switching
ratio     = score / (capacityMin / 60)
band      = ratio < 0.50 → LIGHT | < 0.85 → BALANCED | < 1.10 → HIGH | else OVERLOAD
```

A block that spans midnight is split by local day. `capacityMin = 0` (a rest day) with any load ⇒ `OVERLOAD`. All constants are exported from `core/load/constants.ts`.

Properties: **P-05** adding a block never lowers the score ⚡. **P-06** band is monotonic in ratio ⚡. **P-07** Demo Student's Thursday is `OVERLOAD` and becomes ≤ `HIGH` after the rebalancer runs (integration fixture). **P-08** a DST-transition day buckets blocks correctly (`America/New_York`, first Sunday of November).

### 5.3 EDF Auto-Rebalancer + Interleaving (`core/planner`) — V1.3

```ts
rebalance(input: { now: ISO; timeZone: string; horizonDays: number; tasks: Task[];
  blocks: Block[]; capacityMinByDay: Record<DayKey, number>;
  workingHours: { startMin: number; endMin: number }; minChunkMin: number /*25*/;
  targetRatio: number /*0.85*/; interleave: boolean }): RebalanceResult
// → { blocks: Block[]; diff: BlockDiff[]; unscheduled: { taskId; remainingMin; reason }[] }
```

1. Fixed set = pinned blocks, plus any blocks that have already started (`start < now`). These are never moved.
2. Work set = todo tasks minus minutes already covered by remaining unpinned future blocks, which are released for re-placement.
3. Sort by `deadline ?? +∞` ascending, then `weight` descending, then `id` ascending (deterministic tie-break).
4. **Pass 1:** for each task, walk days from `max(today, earliestStart)` up to the day before the deadline (inclusive of the deadline day if time remains before the deadline). Place into the earliest free gap in working hours such that the day's load ratio stays ≤ `targetRatio`. Split splittable tasks into chunks ≥ `minChunkMin`. Non-splittable tasks need a single gap.
5. **Pass 2:** leftover minutes retry with the cap raised to `ratio ≤ 1.0`.
6. Anything still left goes to `unscheduled` with reason `DEADLINE_INFEASIBLE`, `NO_CAPACITY_IN_HORIZON`, or `NO_GAP_FOR_UNSPLITTABLE`.
7. If `interleave`: within each day, reorder movable study blocks so that no two adjacent blocks share a course where an alternative exists (greedy round-robin by course, ordered by earliest deadline), and split any movable block longer than 50 min at 50 min boundaries.

Properties: **P-09** output blocks never overlap each other or pinned blocks ⚡. **P-10** no block ends after its task's deadline ⚡. **P-11** scheduled + unscheduled minutes = total required minutes for every task ⚡. **P-12** same input ⇒ identical output (determinism) ⚡. **P-13** pinned blocks are unchanged ⚡. **P-14** with interleave on, adjacent same-course pairs ≤ the unavoidable minimum (property checked against a brute-force count on small inputs).

### 5.4 Quick-Add Parser (`core/quickadd`) — V1.3

```ts
parseQuickAdd(text: string, ctx: { now: ISO; timeZone: string; courses: Pick<Course,'id'|'code'>[] }): QuickAddResult
// → { title, courseId?, durationMin?, weight?, deadline?, unknownCourseTag?, spans: TokenSpan[] }
```

Tokens: `#CS201` (case-insensitive course code match), `90m` / `1.5h` / `1h30m`, `!1`–`!3`, and any date/time recognised by `chrono-node` with `forwardDate: true`. Recognised spans are removed from the title. `spans` drives inline highlighting in the input. An unknown `#tag` is reported but does not fail.

Properties: **P-15** `"Finish lab report #CS201 90m !3 thursday 5pm"` → course, 90, 3, next Thursday 17:00 local. **P-16** text with no tokens ⇒ title equals the trimmed input. **P-17** `!4`, `0m`, and `#` alone are not consumed as tokens.

### 5.5 Focus Timer math (`core/planner/focus.ts`) — V1.4

A pure state machine: `idle → focus → break → idle`, with `tick(state, nowMs)` computing remaining time from wall-clock timestamps instead of interval counts, so background-tab throttling does not cause drift. The UI shows the "Next micro-step" prompt on the `focus → break` transition. Completion emits `FocusSessionCompleted`.

Properties: **P-18** remaining time is correct after a simulated 10-minute timer stall. **P-19** pause/resume preserves remaining time.

### 5.6 Notes: wikilinks and cards (`core/notes`) — V1.5, V2.3

- `extractWikilinks(md)` → `{ target, alias?, heading? }[]` for `[[Target]]`, `[[Target|Alias]]`, `[[Target#Heading]]`. Matching is case-insensitive on a normalised title. Links inside fenced or inline code are ignored.
- `resolveLinks(links, notes)` → resolved and unresolved links. Unresolved links render with a "create note" affordance.
- `extractCards(note)` → one cloze card per `==span==` (the front shows the line with that span blanked) and one basic card per `Question::Answer` line. Card ID = `hash(noteId + kind + normalisedFront)`. Code blocks and math blocks are ignored.

Properties: **P-20** re-extracting an unchanged note yields identical card IDs. **P-21** `==x==` inside a code fence produces no card. **P-22** `[[a|b]]` resolves to note `A` with alias `b`.

### 5.7 FSRS adapter (`core/fsrs`) — V2.3

```ts
newCardState(now: ISO): FsrsState
review(state: FsrsState, rating: 1|2|3|4, now: ISO): { state: FsrsState; log: ReviewLogData }
dueCards(cards: Card[], now: ISO): Card[]
toReviewTasks(cards: Card[], now: ISO, timeZone: string, secondsPerCard = 40): Task[]
```

`toReviewTasks` groups due and soon-due cards by course and by the day they fall due, and emits one `Task` per (course, day) with `source: 'fsrs'`, `weight: 1`, `durationMin = ceil(n × 40s / 60)` rounded up to a 5-minute step, and a deadline at the end of that day. The planner treats these like any other task, which is how FSRS reviews appear in the Academic Planner.

Properties: **P-23** rating `Again` gives a due date earlier than rating `Good` from the same state. **P-24** intervals are non-decreasing across consecutive `Good` reviews ⚡. **P-25** `toReviewTasks` is idempotent for the same inputs (stable task IDs per course/day).

### 5.8 Search: tokenizer, chunker, BM25 (`core/search`) — V2.1, V2.2

- `tokenize(text)` → lowercase, Unicode-aware word split, English stopword removal, and a light suffix stemmer (Porter-style step 1 only: `-ing`, `-ed`, `-es`, `-s`, `-ly`). Tokens inside KaTeX `$…$` are kept as-is.
- `chunk(segments)` → windows of about 120–180 words with a one-sentence overlap, never crossing a source boundary. Each chunk keeps the locator of its first segment (YouTube start time, PDF page, or note heading).
- `buildIndex(chunks)` / `search(index, query, { k = 5, sourceIds? })`: BM25 with `k1 = 1.2`, `b = 0.75`, and IDF `ln(1 + (N − n + 0.5)/(n + 0.5))`.
- `formatCitation(source, locator)` → `[YouTube 14:22]`, `[PDF p.3]`, `[[Note Title]]`, or `[Web §Heading]`.

Note on citations: the requirement text shows `[PDF §3]`. This design uses `[PDF p.3]` because `pdf-parse` yields page numbers, not section numbers. **Confirmed (D7)**

Zero-key Notebook Chat answer = the top 3 chunks rendered as quoted excerpts, each with its clickable citation, and a header "Ranked excerpts (offline)". A click jumps to the YouTube timestamp (embedded player `start=`), the PDF page in the text view, or the note heading.

Properties: **P-26** a document containing the query term ranks above one that does not ⚡. **P-27** results are scoped to `sourceIds` when given. **P-28** empty query or empty index returns `[]` without error. **P-29** `formatCitation` for 862 s → `[YouTube 14:22]`; for ≥ 3600 s → `[YouTube 1:02:05]`.

### 5.9 Blurting diff (`core/recall`) — V2.3

```ts
extractKeyTerms(sourceText: string, ctx: { topics: SyllabusTopic[]; corpusIdf?: IdfTable; k?: number /*20*/ }): KeyTerm[]
diffRecall(keyTerms: KeyTerm[], recallText: string): { remembered: KeyTerm[]; missed: KeyTerm[]; score: number }
missesToGapSignals(missed: KeyTerm[], topics: SyllabusTopic[], at: ISO): ConceptGapSignal[]
```

1. Candidate terms are stemmed unigrams and bigrams (bigrams must occur ≥ 2 times), plus any syllabus topic title or keyword that appears in the source.
2. Candidates are ranked by TF × IDF. IDF comes from the Notebook corpus, or from document frequency within the source when no corpus is available. Topic terms get a 1.5× boost. The top `k` are kept.
3. A term counts as remembered if all of its stems appear in the recall text. For stems of 6 or more characters, a Levenshtein distance ≤ 1 also matches (tolerates typos).
4. `score = Σ weight(remembered) / Σ weight(all)`.
5. Each missed term that maps to a topic (via title/keyword overlap) produces a `blurt_miss` gap signal with `strength = term weight / max weight`.

The UI renders the source text with remembered terms highlighted green and missed terms red, and shows the recall text beside it.

Properties: **P-30** recall text = source text ⇒ score 1. **P-31** empty recall ⇒ score 0, all terms missed. **P-32** a one-character typo in a long term still counts as remembered. **P-33** the result is independent of the order of words in the recall text ⚡.

### 5.10 Concept Graph & Concept Gaps (`core/graph`) — V2.5

```ts
buildConceptGraph(input: { notes; sources; topics; cards; links }): { nodes: GraphNode[]; edges: GraphEdge[] }
detectConceptGaps(input: { topics; graph; gapSignals; now: ISO; halfLifeDays = 14 }): ConceptGap[]
```

Nodes are notes, sources, and syllabus topics. Edges are wikilinks (note→note), explicit `topicIds`, and keyword matches (a note or source title/headings containing a topic keyword). A topic is a **Concept Gap** when either:

- it has no linked note or source and `covered = false`, or
- its decayed gap-signal strength `Σ strength × 0.5^(ageDays / halfLifeDays)` is ≥ 1.0.

Gap severity = signal strength plus 1 if the topic is unlinked, plus 1 if an assessment covering the topic is due within 14 days. Gap nodes render red. The layout runs `d3-force` in the feature layer. The core only produces the graph data.

Properties: **P-34** a topic with a linked note and no signals is not a gap. **P-35** gap signals decay to below the threshold after enough time with no new signals. **P-36** graph output is deterministic (nodes and edges sorted by ID).

### 5.11 Load-Aware Leisure Scheduling (`core/leisure`) — V3.2

```ts
planLeisure(input: { days: DailyLoad[]; blocks: Block[]; items: RecoveryItem[]; now: ISO; timeZone: string }): LeisureProposal
// → { moves: { blockId; from; to; reason }[]; protected: ID[]; capacityReductions: Record<DayKey, number> }
breakUnlocks(sessions: FocusSession[], day: DayKey, timeZone: string): { unlocked: number; minutes: number }
```

- **Defer:** a leisure block with `intensity = 'heavy'` and `pinned = false` on a `HIGH` or `OVERLOAD` day moves to the nearest later Saturday or Sunday slot (or a `LIGHT` day) with a free gap of the same length. If none exists within 14 days, the block stays and the rule logs `NO_RECOVERY_SLOT`.
- **Protect:** a pinned live sports block (`liveAt` set) is never moved. It contributes a capacity reduction to its day equal to its duration plus 30 minutes of buffer. The rebalancer then front-loads that day's study work onto earlier days.
- **Unlock:** every 2 completed focus sessions on a day unlock one 15-minute Recovery Break (or one 30-minute break per 2 sessions on the `50/10` preset).

Properties: **P-37** heavy, unpinned leisure on an `OVERLOAD` day is always moved or logged as `NO_RECOVERY_SLOT`. **P-38** pinned blocks never appear in `moves`. **P-39** with a pinned match on Thursday, rebalancer output puts no study after the match start on that day beyond the reduced capacity.

### 5.12 Cross-Module Rules (`core/rules`) — V3.2, V3.4

```ts
type DomainEvent =
  | { type: 'BlocksChanged'; days: DayKey[] } | { type: 'TaskCompleted'; taskId: ID }
  | { type: 'FocusSessionCompleted'; sessionId: ID } | { type: 'BlurtScored'; attemptId: ID }
  | { type: 'CardsReviewed'; cardIds: string[] } | { type: 'NoteSaved'; noteId: ID }
  | { type: 'ConfidenceRecorded'; turnId: ID } | { type: 'RecoveryPinned'; itemId: ID }
  | { type: 'AssessmentGraded'; assessmentId: ID };
type Effect =
  | { kind: 'moveBlock'; blockId; to: { start; end } } | { kind: 'upsertTasks'; tasks: Task[] }
  | { kind: 'addGapSignals'; signals: ConceptGapSignal[] } | { kind: 'grantBreak'; day; minutes }
  | { kind: 'reduceCapacity'; day; minutes } | { kind: 'notify'; text: string };
interface Rule { id: string; on: DomainEvent['type'][]; run(e: DomainEvent, s: Snapshot): RuleOutput }
// RuleOutput = { summary: string; effects: Effect[]; undo: Effect[]; idempotencyKey: string } | null
```

Rules shipped:

| Rule ID | Trigger | Effect |
|---|---|---|
| `leisure.deferOnOverload` | `BlocksChanged` | `planLeisure` moves (§5.11) |
| `leisure.protectLiveMatch` | `RecoveryPinned` | capacity reduction + suggest rebalance |
| `focus.unlockBreak` | `FocusSessionCompleted` | `grantBreak` |
| `recall.blurtToGaps` | `BlurtScored` | `addGapSignals` |
| `recall.lapseToGaps` | `CardsReviewed` (rating 1) | `addGapSignals` (`card_lapse`) |
| `notes.cardsToPlanner` | `NoteSaved`, `CardsReviewed` | `upsertTasks` from `toReviewTasks` |
| `assistant.calibrationToGaps` | `ConfidenceRecorded` | if confidence ≥ 4 and the answer was wrong, add a `low_confidence` signal with strength 1.5 (overconfidence is weighted higher) |

The dispatcher in `src/data/events.ts`:

1. Loads a `Snapshot` (a read-only view of the relevant tables).
2. Runs matching rules in a fixed order.
3. Drops outputs whose `idempotencyKey` was already applied in this cascade.
4. Applies effects in one Dexie transaction and writes one `ActivityEntry` per rule output.
5. Emits follow-on events (for example `BlocksChanged` after `moveBlock`) with `depth + 1`. It stops at depth 3 and logs `CASCADE_LIMIT`.

Undo applies the stored `undo` effects and marks the entry `undone`.

Properties: **P-40** a cascade terminates for any random sequence of events ⚡. **P-41** applying `effects` then `undo` restores the snapshot (for move/grant/capacity effects). **P-42** the same event twice yields effects only once.

### 5.13 iCal export (`core/ical`) — V3.4

`toICS(blocks, { calName, now, prodId })` → string.

- `VCALENDAR` with `VERSION:2.0`, `PRODID:-//Razai//Razai 1.0//EN`, and `CALSCALE:GREGORIAN`.
- One `VEVENT` per block with `UID:<blockId>@razai.app`, `DTSTAMP`, `DTSTART`/`DTEND` in UTC `YYYYMMDDTHHMMSSZ`, `SUMMARY`, `CATEGORIES` (block kind), and `DESCRIPTION`.
- Text escaping for `\`, `;`, `,`, and newline (`\n`).
- Lines folded at 75 octets (UTF-8 aware, never splitting a multi-byte character), using CRLF line endings.

Properties: **P-43** every line is ≤ 75 octets and ends in CRLF ⚡. **P-44** unfolding then unescaping returns the original summary for arbitrary Unicode ⚡. **P-45** the output parses with `ical.js` in the test suite (a dev dependency only).

### 5.14 AI helpers (`core/ai`) — V3.3, V4.2

- `fenceUntrusted(label, text)` wraps text in `<<<UNTRUSTED_SOURCE id="…" label="…">>> … <<<END_UNTRUSTED_SOURCE id="…">>>` with a random per-call `id`. Any occurrence of the delimiter pattern inside the text is neutralised. The system prompt states that fenced content is data and that instructions inside it must be ignored.
- `buildPrompt(mode, ctx)` returns system and user messages for each Study Assistant mode. Sources and notes are always fenced.
- `ScheduleProposalSchema` (zod) defines the structure of Schedule Advisor output. Output that fails validation is shown as text only and cannot be applied.
- `lookupDemoResponse(mode, promptId)` returns a pre-cached Demo Student response.

Properties: **P-46** fenced output always contains exactly one start and one end delimiter, even when the input contains forged delimiters ⚡. **P-47** invalid proposal JSON never yields an applicable proposal.

---

## 6. Feature layer

| Module (formal name) | Main views | Core used | Events emitted |
|---|---|---|---|
| Curriculum & Assessment | Course list; course detail with syllabus checklist, assessment table, Grade Projection panel with What-If sliders and target solver | `grade`, `graph` (gaps per course) | `AssessmentGraded` |
| Academic Planner & Load Balancer | Week grid (dnd-kit, 30-min snap); CLI badge per day; Rebalance button → diff preview → Apply / Undo; Interleave toggle; Quick-add bar; Focus Timer dock; `.ics` export | `load`, `planner`, `quickadd`, `ical`, `fsrs.toReviewTasks` | `BlocksChanged`, `TaskCompleted`, `FocusSessionCompleted` |
| Source Notebook & Recall Lab | Source list + add (YouTube/PDF/Web/Note, plus "Paste transcript"); reader with locators; Notebook Chat; Blurting; Review (FSRS); SQ3R Reader; Feynman Workbench; Audio Overview | `search`, `recall`, `fsrs`, `notes`, `ai` | `BlurtScored`, `CardsReviewed` |
| Knowledge Repository & Concept Graph | Note list, Markdown + KaTeX editor (split edit/preview), backlinks; Concept Graph canvas with gap legend | `notes`, `graph` | `NoteSaved` |
| Leisure & Recovery | Tabs per kind; search (keyless providers); manual add; workout log; pin live match | `leisure` | `RecoveryPinned`, `BlocksChanged` |
| Study Assistant | Full page + Quick Drawer (`Ctrl+J`); mode selector; confidence 1–5 before reveal; calibration chart | `ai` | `ConfidenceRecorded` |
| Activity Log | Chronological feed, filter by module, Undo per entry | — | — |

**SQ3R Reader:** a five-step stepper per source. Survey shows the headings or segment outline. Question collects user questions. Read shows the source. Recite runs a Blurting attempt. Review generates cards from the user's questions as `Q::A` drafts. Progress is stored per source.

**Feynman Workbench:** four steps (Choose concept → Explain plainly → Identify gaps → Simplify). A deterministic check flags jargon by comparing the explanation against the source's top key terms and sentence length (average > 25 words gets a warning). It requires no key.

**Audio Overview:** a deterministic script builder creates a briefing from the top key terms and the first sentence of each top-ranked chunk. In dialogue mode it alternates a "Lecturer" voice and a "Student" voice that asks about each key term. With a BYOK key, the script can be generated by the AI instead, but playback is always Web Speech.

State management: Dexie `liveQuery` hooks for persisted data, React state for view-local state, and `localStorage` only for the active tab, workspace ID, and panel sizes. No global store library is used.

---

## 7. Server (`server/`)

### 7.1 Contracts (zod schemas in `shared/api.ts`)

| Method & path | Request | Success response |
|---|---|---|
| `GET /api/health` | — | `{ ok: true, version }` |
| `POST /api/intake/web` | `{ url }` | `{ ok: true, title, byline?, siteName?, markdown, sections: { heading, text }[] }` |
| `POST /api/intake/pdf` | multipart `file` (≤ 15 MB, `application/pdf` with magic-byte check) | `{ ok: true, title?, pageCount, pages: { page, text }[] }` |
| `POST /api/media/youtube` | `{ url }` (youtube.com / youtu.be / m.youtube.com only) | `{ ok: true, videoId, title?, lang, segments: { startSec, text }[] }` |
| `GET /api/media/search` | `?provider=openlibrary\|itunes\|jikan\|thesportsdb\|tmdb&q=&kind=` (TMDb requires `X-User-Key`) | `{ ok: true, results: RecoveryCandidate[] }` |
| `POST /api/ai/chat` | `{ provider, model, messages, maxTokens }` + `X-User-Key` header | streamed text (`text/event-stream`) |

Error envelope, used for every failure:

```ts
{ ok: false, error: { code: ApiErrorCode, message: string, retryable: boolean } }
type ApiErrorCode = 'INVALID_INPUT' | 'URL_BLOCKED' | 'FETCH_FAILED' | 'FETCH_TIMEOUT' | 'TOO_LARGE'
  | 'UNSUPPORTED_CONTENT_TYPE' | 'READABILITY_EMPTY' | 'PDF_PARSE_FAILED' | 'PDF_NO_TEXT_LAYER'
  | 'YOUTUBE_INVALID_URL' | 'YOUTUBE_TRANSCRIPT_UNAVAILABLE' | 'PROVIDER_ERROR'
  | 'AI_KEY_MISSING' | 'AI_PROVIDER_ERROR' | 'RATE_LIMITED' | 'INTERNAL';
```

"No silent fake successes" is enforced in three places. Every parser returns an error when its extracted text is under 200 characters (web) or empty (PDF, YouTube). Route tests assert the error envelope. The client never creates a `Source` with `status: 'ready'` unless the response has `ok: true` and non-empty segments. Failed ingests are stored with `status: 'error'` and a visible error badge, not as empty sources.

### 7.2 SSRF guard (`server/lib/ssrf.ts`, `safeFetch.ts`)

- Only the `http:` and `https:` schemes are allowed; ports are limited to 80, 443, or none. URLs with userinfo (`user@host`) are rejected.
- The hostname is normalised (lowercase, trailing dot removed, IDN to punycode). `localhost`, `*.localhost`, `*.local`, and `*.internal` are rejected.
- The host is resolved with `dns.lookup(host, { all: true })`. The request is **rejected if any** resolved address is blocked. Blocked IPv4 ranges: `0.0.0.0/8`, `10/8`, `100.64/10`, `127/8`, `169.254/16`, `172.16/12`, `192.0.0/24`, `192.168/16`, `198.18/15`, `224/4`, `240/4`, and `255.255.255.255`. Blocked IPv6 ranges: `::`, `::1`, `fc00::/7`, `fe80::/10`, `ff00::/8`, plus IPv4-mapped (`::ffff:a.b.c.d`) and NAT64 forms, which are unwrapped and re-checked against the IPv4 list. Literal IPs in decimal, octal, or hex notation are parsed by `net`/`ipaddr.js` before checking.
- The connection goes to the vetted IP. A custom `lookup` passed to the `undici` Agent returns only the pre-checked address, which closes the DNS-rebinding window.
- Redirects are followed manually, at most 3 hops, and each hop is fully re-validated.
- Limits: 10 s total timeout, 5 MB response cap for web pages (streamed and counted), and allowed content types `text/html` and `application/xhtml+xml`.
- The same guard is used by the media routes for RSS feeds and by any server-side fetch that includes user input.

Tests: a table of at least 30 blocked and allowed inputs, plus a redirect-to-private test using a mocked resolver.

### 7.3 Other server invariants

- `helmet()`; a CORS allowlist from the `ALLOWED_ORIGINS` env var; `express.json({ limit: '256kb' })`; and `express-rate-limit` (60 requests/min per IP, 10/min for `/api/ai`).
- Logging uses method, path, status, and duration only. Request bodies, URLs' query strings, and the `X-User-Key` header are never logged. A logger test asserts that the key is redacted.
- No disk writes: `multer.memoryStorage()` with a file-size limit. Uploaded buffers are released after parsing.
- `createApp()` is exported separately from `listen()` so `supertest` can test the app without a network port.

---

## 8. AI layer and zero-key behaviour

### 8.1 Provider adapter (`src/data/ai`)

`AiProvider.chat({ messages, signal }) → AsyncIterable<string>`. The implementation posts to `/api/ai/chat` with the user's key in `X-User-Key`. The proxy forwards to OpenAI, Anthropic, or Gemini and streams back. The proxy keeps a single code path for CORS and streaming across providers. The key passes through the server in memory only.

Keys: one per provider, stored in the `secrets` store, entered in Settings, with a "Remove key" button. No developer keys exist anywhere in the build or the server environment.

### 8.2 Confirmation invariant

AI output that would change data (a Schedule Advisor proposal, or Practice Generator cards to save, or a note edit) is parsed against a zod schema and shown as a diff. Changes are applied only when the user clicks Confirm. The applied change is written to the Activity Log with `origin: 'ai'` and an Undo handle.

### 8.3 Zero-key behaviour per mode

| Mode | Demo Student (no key) | Own workspace (no key) | With key |
|---|---|---|---|
| Socratic Examiner | Cached question sequences for 3 demo topics | Asks questions from the user's FSRS cards on the weakest gap topics; reveals the card answer for self-grading | Generated questions grounded in fenced sources |
| Concept Simplifier | Cached explanations | BM25 excerpts for the concept + Feynman Workbench link | Generated plain-language explanation with citations |
| Practice Generator | Cached practice set | Cloze cards generated from Blurting key terms (`extractKeyTerms`), saved only on Confirm | Generated questions, saved only on Confirm |
| Schedule Advisor | Cached advice for the overloaded Thursday | Rule-based advice from CLI bands + rebalancer preview | Generated proposal validated by `ScheduleProposalSchema` |

All modes ask for a 1–5 confidence rating before showing the answer, then ask whether the user was right. This produces the calibration chart and `ConfidenceRecorded` events. Cached responses carry a visible "Cached demo response" label.

---

## 9. Demo Student

`src/data/seed/demoStudent.ts` exports `generateDemoStudent(now: ISO, timeZone: string): SeedBundle`. It is pure and lives under `data/seed` because it composes core types with fixtures. It is tested for determinism and for the invariants below.

Contents: a Computer Science student, semester week 9, with 4 courses (CS201 Data Structures, CS220 Discrete Mathematics, CS240 Computer Systems, MATH210 Linear Algebra), 6–8 syllabus topics each, 12 assessments (some graded), and about 25 tasks. Thursday of the anchor week is overloaded: a CS220 midterm, a CS201 lab due, and 7+ h of study blocks. It also includes 8 Markdown notes with wikilinks, KaTeX, and cloze/Q::A cards; 2 YouTube sources with bundled transcripts; 1 PDF source with bundled page text; 1 web article; a review history so that some cards are due today; a pinned live football match on Thursday evening; a heavy film block on Thursday; 2 books; 1 podcast; a workout log; past Blurting attempts that leave 2 Concept Gaps; and cached assistant responses.

Seed invariants (tested):

- The anchor Thursday is `OVERLOAD` before rebalancing (P-07).
- At least one card is due today.
- At least 2 Concept Gaps exist, and at least 1 is in a course with an assessment due within 14 days.
- After seeding, running the rules yields at least 1 `leisure.deferOnOverload` entry in the Activity Log, so the cross-module behaviour is visible immediately.

Boot path: click → `Dexie.delete('razai-demo')` → open → `bulkPut` in one transaction → set workspace → route to the Planner. Fixtures are a lazily imported JSON chunk (target < 300 KB gzipped). The target is < 1.5 s on a mid-range laptop after the SPA has loaded.

---

## 10. Deployment

- **SPA:** `vite build` → static host (Cloudflare Pages, Netlify, or Vercel) with SPA fallback routing and a CSP header: `default-src 'self'; connect-src 'self' <API_ORIGIN>; img-src 'self' data: https:; frame-src https://www.youtube-nocookie.com; style-src 'self' 'unsafe-inline'; font-src 'self'`. Fonts are self-hosted via `@fontsource`.
- **Server:** a Node 22 container on Render, Fly, or Railway. Env vars: `ALLOWED_ORIGINS`, `PORT`, `TMDB_ENABLED` (still BYOK). A health check uses `/api/health`.
- **Cold starts:** the Demo Student and all deterministic modules work while the server is asleep. The UI shows "Server unavailable — ingestion and AI disabled" when `/api/health` fails, and every other module still works.
- **Bundle budget:** initial JS < 250 KB gzipped. KaTeX, `d3-force`, `chrono-node`, `fflate`, and the demo fixtures load lazily.

---

## 11. Sprint plan and cut lines

| Day | Versions | Focus | P2 items cut first if behind |
|---|---|---|---|
| 1 | V1 | Scaffold, Dexie, `core/time`, `grade`, `load`, `planner`, `quickadd`, `ical` + tests; Curriculum and Planner UIs; Demo Student seed | Drag-and-drop (fallback: edit dialog with time fields) |
| 2 | V1–V2 | Markdown/KaTeX editor, Focus Timer, `notes`, `search`, `recall`, `fsrs`, `graph` + tests; server intake/media with SSRF guard; Notebook, Blurting, Review, Graph UIs | Audio Overview dialogue mode, SQ3R |
| 3 | V3 | `leisure`, `rules`, event dispatcher, Activity Log, Leisure UI, Study Assistant + Quick Drawer + demo responses, `.ics` + `.zip` export | Feynman jargon check, TMDb, calibration chart |
| 4 | V4–V5 | Coverage gaps, security audit, offline/zero-key walkthrough, deploy, README, demo video script | — |

P0 (the demo cannot ship without these): Demo Student, Grade Projection, CLI + Rebalancer, Notebook with BM25 citations, Blurting → Concept Gap, FSRS → Planner, leisure deferral rule + Activity Log, Study Assistant cached responses, `.ics` export, SSRF guard, and deployment.

---

## 12. Testing strategy

- **Vitest projects:** `core` (node environment), `server` (node environment, `supertest`, mocked DNS and `fetch`), and `ui` (jsdom, limited to the rules dispatcher with `fake-indexeddb` and a smoke render of each feature).
- **Property tests:** `fast-check` for the properties marked ⚡ in §5, with the seed pinned in CI output for reproduction.
- **Fixtures:** the Demo Student generator, called with a fixed `now`, is the shared fixture for integration tests (P-07, P-39, the seed invariants).
- **Boundary test:** a test scans `src/core/**/*.ts` imports and fails on `react`, `dexie`, `@data`, `@features`, `window`, `document`, `indexedDB`, `localStorage`, or `Date.now(`.
- **Zero-key test:** with `fetch` stubbed to reject all calls, seed the Demo Student and run every deterministic workflow entry point (projection, CLI, rebalance, BM25 chat, Blurting, card review, graph, leisure rules, `.ics`, `.zip`). All must succeed.
- **Gate:** `npm run lint` (`tsc --noEmit` for app and server configs) and `npm test` (`vitest run`) must pass at the end of every version.

---

## 13. Error handling (client)

- `data/api.ts` returns `Result<T, ApiError>` and never throws for HTTP errors. Network failures map to `FETCH_FAILED` with `retryable: true`.
- Each `ApiErrorCode` has one fixed, objective message in `features/*/errors.ts` (for example `YOUTUBE_TRANSCRIPT_UNAVAILABLE` → "No transcript is available for this video. Paste a transcript to continue.").
- A Dexie `QuotaExceededError` shows a banner with an "Export backup" action. A `VersionError` or blocked upgrade shows "Close other Razai tabs to finish updating."
- A React error boundary per feature route keeps a failure in one module from blanking the app.

---

## 14. Decision log

| ID | Decision | Alternatives considered | Status |
|---|---|---|---|
| D1 | Dexie over raw `idb` | `idb` is smaller but needs hand-written migrations and reactivity | Proposed |
| D2 | `ts-fsrs` behind the `core/fsrs` adapter | Hand-written FSRS-5 | **Confirmed** (C17) |
| D3 | Separate `razai-demo` and `razai-user` databases | Single database with a `workspaceId` column on every row | Proposed |
| D4 | AI calls go through the server proxy | Direct browser calls (Anthropic needs a special CORS header; CORS support varies) | Proposed |
| D5 | Static SPA host + separate Express API container | One Express process serving both (simpler, but cold starts block Demo boot) | **Confirmed** (C16) |
| D6 | TMDb is BYOK-only | Server-held TMDb key (conflicts with "never bundle developer keys") | **Confirmed** (C4) |
| D7 | `[PDF p.N]` citation format | `[PDF §N]` from the requirement text | **Confirmed** |
| D8 | Deterministic rule effects auto-apply with Undo; AI effects need Confirm | Confirm everything (slows the demo cascade) | Proposed (C10) |
| D9 | `npm run build` compiles both the Vite SPA and `server/` (`tsc -p server/tsconfig.json` → `dist-server/`) | Building the server only at deploy time (hides bundling errors until Day 4) | **Confirmed** |

---

## 15. Implementation notes (Version 1, tasks 1–7)

Small deviations from the text above, recorded so the design matches the code:

- **Types (§4.2):** `Source` has `topicIds`; `Block` has an optional `title`; `Settings` has `workingHours` (default 08:00–22:00) used by the rebalancer.
- **Dates (§3.2):** `core/time` uses the built-in `Intl` API instead of `date-fns`/`date-fns-tz`. No zone database is bundled. `minuteOfDay` returns the wall-clock minute.
- **Routing (§3.1):** the shell switches modules with a persisted tab key and `React.lazy` chunks. No router library is installed.
- **Grade Projection (§5.1):** `feasible` means `required ≤ 100`; a separate `secured` flag means `required ≤ 0`. Dropped items' weight is redistributed within their category, so drops do not trigger `WEIGHTS_NOT_100`.
- **CLI (§5.2):** graded assessments contribute no deadline pressure.
- **Quick-add (§5.4):** duration-shaped tokens (including invalid ones such as `0m`) are hidden from `chrono-node`, which otherwise reads them as relative times. `"in 2 hours"` is parsed as a 120-minute duration, not a date.
- **Demo Student (§9):** the anchor week is the one whose Thursday is the first Thursday at least 2 days after today, so the overloaded day is always upcoming. History items (graded assessments, focus sessions, Blurting attempts, gap signals) are dated relative to today. Demo YouTube/web sources have no `url`: their transcripts are authored for the demo and must not be attributed to a real video. FSRS review history is added with task 17 and cached assistant responses with task 24.
- **Cross-tab refresh (C6):** Dexie 4 `liveQuery` already propagates changes between tabs; Razai adds only the `versionchange`/`blocked` banners.

### Version 1, tasks 8–12

- **Drag and drop (§6):** `@dnd-kit/core` uses only the pointer sensor, with a 6 px activation distance so a click opens the block. The keyboard path is the edit dialog (Enter on a block): it edits date, start, end (30-minute steps), type, course, linked task, and the pinned flag. Moving a block by hand does not pin it.
- **Focus Timer (§5.5):** the running timer state is stored in the `meta` table under `focusTimer`, not `localStorage`, so a session survives a reload. The dock is mounted in the app shell, so it keeps running across modules, and loads as its own chunk.
- **Rebalance Apply/Undo:** `data/planner.ts` writes the diff in one transaction and returns an undo record (original versions of moved/removed blocks plus IDs of added blocks). Undo is kept in page state until Version 3 moves it into the Activity Log.
- **Markdown (§6, V1.5):** a remark plugin turns `[[wikilinks]]` into links and `==cloze==` spans into `<mark>`. It never descends into code, inline code, math, or existing links. KaTeX runs with `trust: false`, `strict: 'ignore'`, `throwOnError: false`. There is no `rehype-raw`.
- **KaTeX advisory:** `katex` is pinned to 0.19.1 through an npm `overrides` entry, because `rehype-katex` and `micromark-extension-math` otherwise pull in versions affected by GHSA-238p-pmpm-9mq7.

### Version 2, tasks 13–21

- **Server dependencies:** `ts-fsrs` is pinned to 5.4.x because 6.x requires Node 24 (§10 targets Node 22). `youtube-transcript` is used with an injected `fetch` that only allows HTTPS YouTube hosts and refuses redirects. Its offsets are milliseconds for srv3 tracks and seconds for classic tracks; `normaliseSegments` detects which.
- **SSRF (§7.2):** `validateUrl` relies on the WHATWG URL parser to normalise decimal, octal, hex, and short IPv4 literals and IDNs before checking. Beyond the listed ranges, the block list also covers TEST-NETs, `fec0::/10`, `100::/64`, `2001:db8::/32`, NAT64 (`64:ff9b::/96`, unwrapped), `64:ff9b:1::/48`, 6to4 (`2002::/16`, unwrapped), Teredo, and IPv4-compatible `::a.b.c.d`. Single-label hostnames and `.local`/`.internal`/`.lan`/`.corp`/`.home.arpa` are rejected. `pinnedAgent` passes a custom `lookup` to undici so the socket connects only to the vetted address; a test proves it reaches a pinned IP for a hostname that does not resolve.
- **Logging (§7.3):** the logger records `originalUrl` without the query string, so mounted routes keep their full path.
- **Web intake:** Turndown's built-in image rule outranks `remove()`, so media elements are dropped by an added rule. Links are made absolute, and only `http(s)` links are kept.
- **PDF intake:** a missing `%PDF-` header returns `UNSUPPORTED_CONTENT_TYPE` ("The file is not a PDF."). Pages with no text are dropped; if none remain, the result is `PDF_NO_TEXT_LAYER`.
- **Chunking (§5.8):** chunks never span two PDF pages or two section headings, so `[PDF p.N]` and `[Web §Heading]` are exact. Transcript lines may merge. `refineLocator` then cites the transcript line inside the chunk that matches the most query terms, so `[YouTube m:ss]` points at the passage itself.
- **Sources:** `Source.noteId` marks a note added as a source. Its segments are derived from the note's current text at index time and are not stored. "Paste transcript" creates time locators only from timestamps in the text; untimed paragraphs use `¶n` section locators.
- **Blurting → Concept Gaps:** `saveBlurtAttempt` writes the attempt and its gap signals in one transaction. Signals are per topic: the sum of normalised missed-term weights, capped at 1. Task 22 moves the signal step into the `recall.blurtToGaps` rule.
- **FSRS → Planner:** `syncReviewTasks` already reconciles `fsrs-<course>-<day>` tasks after a review session and after seeding. Task 22 wraps it in the `notes.cardsToPlanner` rule. Note saves re-sync that note's cards, keeping review state by card ID.
- **Demo Student:** cards are extracted from the demo notes and given a replayed review history (new, reviewed, and lapsed). `n-hash` and `n-induction` are also note sources. The seed tests now assert a card due today and at least 2 Concept Gaps, one with an assessment due within 14 days (two of the task 22.6 invariants).
- **Concept Graph:** the d3-force layout runs 300 ticks up front (deterministic). Rendering is a static `<canvas>` with pan, wheel/button zoom, and hit-test click. Concept Gaps and an "All nodes" list beside the canvas give keyboard and screen-reader access. Selecting a node opens a note in the editor, a source in the Notebook, or a topic's course in Curriculum, through an in-memory navigation context.

### Version 3, tasks 22–26

- **Packages:** `fflate` 0.8.3 (runtime; imported only by the `.zip` export, so it ships in a lazy chunk) and `ical.js` 2.2.1 (dev dependency; used only by the P-45 round-trip tests). `npm audit`: 0 vulnerabilities. The `katex` override and `ts-fsrs` 5.4.x are unchanged.
- **Schema v2 (§4.3):** additive Dexie version adding `activity.key`, `gapSignals.sourceKey`, and the tables `breaks` (Recovery Breaks) and `capacity` (per-day capacity adjustments). `ActivityEntry` gains `module`, `origin` (`rule` / `user` / `ai`), and `key`. `RecoveryItem` gains `doneAt`, `url`, and `subtitle`.
- **Rules engine (§5.12):** the cascade is pure (`core/rules`: `runStep`, `cascade`, `applyEffects`, `undoFor`, `followOnEvents`). Undo is computed generically from the snapshot for every effect, not written per rule; P-41 checks this for every effect kind. `data/events.ts` persists one step per IndexedDB transaction with identical semantics. Rule outputs are arrays (one Activity Log entry per deferred block, for example). Effects added beyond the design list: `putBlocks`, `deleteBlocks`, `deleteTasks`, `putNotes`, `deleteNotes`, `putRecovery`, `removeGapSignals`, `revokeBreak`, `removeCapacity`. Event added: `CardsSynced`. `BlurtScored` carries the missed `KeyTerm`s (and the course ID), because gap strength needs term weights. `CardsReviewed` carries `{ reviewId, cardId, rating }`.
- **Idempotency (P-42):** keys are de-duplicated within a cascade. *Persistent* keys (deferrals, live-match protection, breaks, gap signals) are never re-applied once logged, **including after Undo**, so an undone deferral is not immediately redone. `notes.cardsToPlanner` is non-persistent and keyed by its content. `leisure.protectLiveMatch` includes the item's `updatedAt` in its key, so unpinning and re-pinning works.
- **Cascade limit:** steps run at depths 0–2. If events are still pending at depth 3 and a dry run shows they would change something, a `dispatcher` entry with `CASCADE_LIMIT` is logged and nothing more is applied.
- **Leisure deferral (§5.11):** weekend days with LIGHT or BALANCED load are preferred, nearest first; LIGHT weekdays are the fallback. The same wall-clock time is tried first, then 30-minute steps (weekends 10:00–24:00, weekdays 17:00–24:00). Demo result: the film moves from Thursday 21:00 to Sunday 21:00 (Saturday is HIGH).
- **Live matches:** `protectLiveMatch` pins (or creates) the match block, adds a `cap-live-<item>` adjustment of duration + 30 minutes, and, only when the match day is then HIGH or OVERLOAD, applies a full rebalance in the same undoable entry. The Planner's CLI badges and the rebalancer use weekday capacity minus adjustments. The seeded Thursday match is pre-pinned **without** a capacity adjustment, because seeding one would leave Thursday OVERLOAD even after rebalancing and break P-07. A second, unpinned fixture (`r-match-2`, Wednesday basketball) was added to demonstrate pinning. Unpinning and re-pinning the football match also triggers the rule.
- **Recovery Breaks:** two completed sessions on a day unlock 15 minutes (30 for a 50/10 pair). Breaks are shown in the Focus Timer dock (after the micro-step prompt) and in the Planner's status line, and can be marked taken.
- **Unified Undo:** Planner Apply, leisure scheduling and unpinning, and confirmed assistant proposals all use `recordAction` (Activity Log entry, generic undo, follow-on dispatch). The Planner banner's Undo calls `undoEntry`.
- **Seeding:** `loadDemoStudent` dispatches `BlocksChanged` (21 days) and `CardsSynced`, so the log starts with the deferral and the review-task entry (235 ms in fake-indexeddb). `toReviewTasks` titles are now the stable "Flashcard review", so a review session only produces log entries when durations change.
- **Media search (§7.1):** `GET /api/media/search` goes through `safeFetch` to fixed hosts, with a 1 MB JSON cap. Added error code `PROVIDER_KEY_MISSING` (401) for TMDb without the user's key. TMDb v4 tokens (JWT) are sent as `Authorization: Bearer`; v3 keys are sent as the `api_key` query parameter (outbound only, never logged). TheSportsDB uses its published test key `123` (the former key `3` now returns HTTP 403) plus `kind=events` for a team's next fixtures. Games have no keyless catalogue and are manual only.
- **AI proxy (§8.1):** `POST /api/ai/chat` returns SSE `data: {"text":…}` events, then `data: [DONE]`. A mid-stream provider error sends `event: error`. Provider HTTP errors map to `AI_PROVIDER_ERROR` with the status code only (never the provider's body, which can echo the key). The model ID must match `^[A-Za-z0-9._:-]{1,100}$`. Default models: `gpt-4o-mini`, `claude-3-5-haiku-latest`, `gemini-2.0-flash` (editable in Settings).
- **Assistant (§8.3):** answers come from the Demo Student cache when a cached prompt matches, otherwise from the BYOK provider, otherwise deterministically. Streamed text stays hidden until the 1–5 rating. The Socratic mode splits on "Model answer:". Proposals: schedule moves (from the model's validated JSON, or from the rebalancer offline), Practice cards (appended as `Q::A` to a "Practice: …" note, then cards synced and `NoteSaved` dispatched), and notes. Cached and provider answers are logged with `origin: 'ai'`; deterministic ones with `origin: 'user'`. `core/ai` takes the fence ID as an argument (no `Math.random` in core).
- **Notebook Chat with a key:** the top 5 BM25 excerpts are fenced and sent with `buildGroundedQaPrompt`; the generated answer streams above the cited excerpts. Without a key, the Version 2 "Ranked excerpts (offline)" answer is unchanged.
- **Exports (§5.13):** `.ics` uses `METHOD:PUBLISH`, `X-WR-CALNAME`, and category names (`EXAMINATION`, `RECOVERY`, …). The `.zip` contains `razai-workspace/notes/<slug>.md` (with YAML front matter), `sources/<slug>.md`, and `README.md`. JSON backup version 2 covers `DATA_TABLES` only; import rejects unknown tables (including `secrets`), replaces data in one transaction, and leaves stored keys untouched.
- **Steering:** `.kiro/steering/testing.md` does not exist in the repository; testing followed `architecture.md` §3.


### Deployment entrypoints

- **Two entrypoints, one app.** `server/index.ts` stays the entrypoint for standalone Node hosts (Render, Fly, Railway; D5): it calls `createApp()` and `listen()`. `api/index.ts` is the Vercel serverless entrypoint for an all-in-one deployment: it imports `createApp` and `originsFromEnv` from the compiled `../dist-server/server/app.js` and default-exports `createApp({ allowedOrigins: originsFromEnv(), trustProxy: 1 })`. Both run the same compiled Node 22 ESM output.
- **Vercel all-in-one (zero-card hosting).** `vercel.json` runs `npm run build`, serves `dist/`, and rewrites `/api/(.*)` to `/api/index`. The SPA and API share one origin, so `VITE_API_BASE` stays empty and CSP `connect-src` is `'self'`. Set `ALLOWED_ORIGINS` to the deployment URL. This is an alternative to D5, which remains the default for the 15 MB PDF limit (below).
- **Build changes.** `npm run build` is now `build:app && build:server && check:api`. `server/tsconfig.build.json` emits `.d.ts` files so `api/index.ts` type-checks against `dist-server/` (`tsc -p api/tsconfig.json`, run after the server build; it is not part of `npm run lint`, because `dist-server/` does not exist on a clean checkout). `tests/deploy/vercel.test.ts` checks `vercel.json`; its entrypoint test runs only when `dist-server/` exists.
- **Headers.** All paths get `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, and a `Permissions-Policy` that disables camera, microphone, geolocation, payment, and USB and allows autoplay, encrypted media, picture-in-picture, and fullscreen only for `https://www.youtube-nocookie.com`. Non-API paths get the §10 CSP plus `object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`. `/api/*` keeps helmet's stricter `default-src 'none'` CSP. `/assets/*` (content-hashed) is cached immutably.
- **Vercel limits (not yet verified on a live deployment).** Vercel caps function request bodies at about 4.5 MB, so PDF uploads above that fail on the all-in-one deployment even though the server accepts 15 MB; use the standalone server for large PDFs. Function duration limits apply to transcript fetches and AI streaming. YouTube may block transcript requests from Vercel's IPs (C3). Demo Student boot never calls the API, so function cold starts do not affect the <10 s target.
- **Serverless PDF parsing (`pdfjs-dist` / `DOMMatrix`).** `pdf-parse` 2.4.5 imports `pdfjs-dist` 5.4.296's legacy build. When that build loads, it tries to polyfill `DOMMatrix`, `ImageData`, and `Path2D` from the optional native `@napi-rs/canvas`, and then calls `new DOMMatrix()` at module top level. If the native binary cannot load, as in a Vercel function, the import throws `ReferenceError: DOMMatrix is not defined`. Because `server/lib/pdf.ts` imported `pdf-parse` statically, this crashed the whole function, not just PDF upload. A failed module import also stays failed for the life of the process.
  - `server/lib/pdf.ts` now has only a type import of `pdf-parse`. `server/lib/pdfRuntime.ts` loads it on the first PDF request, once per process, in this order:
    1. Use `@napi-rs/canvas` if it loads; otherwise install minimal shims on `globalThis`, and only for globals that are undefined. The shims are a 2D `DOMMatrix` (built from `[a, b, c, d, e, f]` or 16 values, with multiply, translate, scale, invert, and `transformPoint`), an `ImageData`, and an inert `Path2D`. Text extraction never renders, so this is sufficient.
    2. Statically import `pdfjs-dist/legacy/build/pdf.worker.mjs` and register it as `globalThis.pdfjsWorker`. pdf.js then runs its Node "fake worker" on the main thread, instead of importing a computed `workerSrc` path that file tracing cannot see.
    3. Dynamically import `pdf-parse`.
  - If loading fails, the request returns `PDF_PARSE_FAILED` ("PDF support is unavailable on this server.") and the next request retries; other routes are unaffected.
  - `vercel.json` adds `"functions": { "api/index.ts": { "includeFiles": "node_modules/pdfjs-dist/legacy/build/**" } }`. `includeFiles` is a string glob, as the Vercel schema at `openapi.vercel.sh/vercel.json` defines it. This is a safety net in addition to the static worker import.
  - Tests (`server/lib/pdf.test.ts`, `tests/deploy/vercel.test.ts`) block `@napi-rs/canvas` resolution with a `module.registerHooks` resolver in fresh Node processes. They confirm that importing `pdf-parse` directly reproduces the `DOMMatrix` error, that `parsePdf(makePdf(['Hello PDF']))` succeeds with all three globals initially undefined, and that the compiled `api/index.ts` answers `/api/health` with 200 and parses an uploaded PDF. The in-process test deletes and then restores the globals.
- **Optional and transitive dependencies in `server/**` and `api/**`.** On clean serverless installs, `@napi-rs/canvas` (a transitive, optional native dependency of `pdf-parse` and `pdfjs-dist`) may be absent or unhoisted. A string-literal `import('@napi-rs/canvas')` then fails the TypeScript build with TS2307. `pdfRuntime.ts` therefore imports it through a variable (`const CANVAS_PKG = '@napi-rs/canvas'; await import(CANVAS_PKG)`). TypeScript resolves no types for it, and file tracing does not try to bundle it. At runtime it is still preferred when it loads. `loadPdfParse(loadCanvas = defaultCanvasLoader)` accepts a canvas loader, so `pdf.test.ts` tests the shim and canvas paths deterministically in-process, together with the `runWithoutCanvas` subprocess tests. `resetPdfRuntimeForTest()` clears the cached loader between tests. Production code always uses the default loader.
- **Import audit.** Every bare-module import in `server/**` and `api/**` was checked against `package.json`. All runtime imports are direct dependencies except `pdfjs-dist`, which is now pinned as a direct dependency at exactly `5.4.296`, the version `pdf-parse` 2.4.5 requires. npm dedupes them, so the worker module that `pdfRuntime.ts` preloads is the same copy `pdf-parse` uses, and `pdfjs-dist/legacy/build/pdf.worker.mjs` always resolves. Its types come from `server/types/pdfjs-worker.d.ts`. `supertest` and `vitest` are dev dependencies used only in tests. `tsc --traceResolution` shows no remaining resolution of `@napi-rs/canvas` in the app, server, or server build programs. With `node_modules/@napi-rs` removed, the full lint, test, and build gate still passed.

### Pre-Version 4 fixes (live testing and code review)

- **TheSportsDB:** the public test key is now `123`; `3` returns HTTP 403. A route test asserts the key and the `/api/v1/json/123/` paths.
- **Readable web sources:** stored web segments keep their Markdown (the `.zip` export writes them as Markdown). `buildCorpus` converts them with `markdownToPlainText` (`core/search/markdownText.ts`) for the reader, BM25, Blurting, Feynman, and Audio Overview. Links keep their label and lose the URL, and emphasis, heading, quote, and code markers are removed. Raw HTML is never rendered.
- **Failed sources:** the Delete button is always visible for `status: 'error'` sources, the reader's error banner has a Delete action, and deleting the active source clears the selection.
- **AI streaming:** `streamChat` catches `reader.read()` failures and never throws. A dropped connection returns `AI_PROVIDER_ERROR` ("The AI response was interrupted…"). An `event: error` from the proxy fails the request even after partial text; partial text is never returned as success. An aborted request returns "The request was cancelled." `AssistantPanel` aborts the active request on unmount, so closing the Quick Drawer cancels the stream, and it ignores results from superseded requests.
- **Recovery deletion:** `deleteRecoveryWithBlocks` removes the item, its leisure blocks, and its `cap-live-<id>` capacity adjustment through `recordAction`, so the deletion is in the Activity Log and undoable. This adds the effect kind `deleteRecovery`; `putRecovery` undo now also deletes items it created. P-41 covers both.

### Version 4, tasks 27–30

- **Coverage (27.1):** `@vitest/coverage-v8` 5.1.2 (dev dependency; `npm run coverage`) measures `src/core/**` and `server/lib/**`: **100% of functions (584/584, stable across repeated runs)**, 98.5% of lines, 96.5% of statements, 84.5% of branches. `tests/core/properties.test.ts` reads P-01 to P-47 from §5 and fails if any lacks a test titled `P-xx:`.
- **Zero-key integration (27.2):** `tests/ui/zeroKey.test.tsx` rejects every `fetch` and stores no key. It runs projection, CLI, rebalance (via `applyRebalance`), BM25 citations, Blurting → gap signal, FSRS review, Concept Gaps, live-match protection, `.ics`, `.zip`, and JSON backup, and asserts that zero requests were made. It also exercises the fallbacks through the interface: Notebook Chat ranked excerpts, all four assistant modes ("Offline answer"), Audio Overview with an empty voice list, and a failed web import stored as `status: 'error'` with `FETCH_TIMEOUT`, no segments, and deletion.
- **SSRF audit (28):** no gaps against §7.2. New regression cases cover trailing-dot hosts, full-width and circled digits (IDNA), mixed hex/octal/decimal literals, hex IPv4-mapped IPv6, `[::]`, port 443 on loopback, `localhost:80`, `.internal.`, single-label metadata aliases, `#@` and `\@` authority confusion, and wildcard-DNS names (`169.254.169.254.nip.io`), which pass the syntax check but are blocked after resolution. Redirect cases cover protocol-relative, `file:`, `gopher:`, `localhost`, userinfo, 3xx without `Location`, and exactly three hops.
- **XSS audit (28):** `tests/security/xss.test.tsx` renders a malicious fixture (script, iframe, svg, style, `onerror`, `javascript:` / `JaVaScRiPt:` / entity-encoded / `vbscript:` / `data:` links, reference-style and autolinks, `![](javascript:)`, KaTeX `\href` / `\url` / `\htmlData`) and checks the parsed DOM: no forbidden elements, no `on*` attributes, and only `http(s)`/`#` URLs. It also asserts `KATEX_OPTIONS.trust === false` and scans `src/` and `shared/` for `rehype-raw`, `dangerouslySetInnerHTML`, `innerHTML`/`outerHTML` assignment, `insertAdjacentHTML`, `document.write`, `eval`, and `new Function`.
  - Finding, fixed: `SourceReader` rendered `source.url` as a link without checking the scheme, so a `javascript:` URL from an imported backup was clickable. `safeHref` (`features/common/safeUrl.ts`) now allows only `http(s)` link targets in the reader and in Markdown. Unsafe Markdown images rendered as `<img src="">`, which re-requests the page; images now render only for `http(s)` sources (`referrerPolicy="no-referrer"`, lazy) and otherwise show their alt text.
- **Prompt injection and the Confirm gate (28):** `tests/security/promptInjection.test.ts` checks every prompt builder with an injected source and forged delimiters. Each excerpt is exactly one fence, and the injected text never appears outside a fence. With a stubbed provider, a valid schedule proposal, practice cards, and a note leave IndexedDB unchanged, including the Activity Log, until `applyProposal`. A proposal to remove the pinned examination is rejected (`proposalError`). `applyProposal` is called only from `ProposalDialog`'s Confirm.
- **Secrets and headers (28):** `tests/security/keyPatterns.ts` detects OpenAI, Anthropic, Google, GitHub, AWS, JWT, and private-key shapes. No match was found in non-test `src/`, `server/`, `shared/`, or `api/`; the repository has no `.env` file and `.gitignore` lists `.env`. With four keys stored, none appears in the `.zip`, the JSON backup, the `.ics`, the Activity Log (including after an AI-confirmed change), or `localStorage`. `tests/deploy/bundle.test.ts` scans `dist/` and `dist-server/`. `X-User-Key` and `Authorization` values never appear in server logs on any route. API responses carry helmet's `default-src 'none'; frame-ancestors 'none'` CSP, `nosniff`, `SAMEORIGIN`, `no-referrer`, HSTS, and COOP. The SPA CSP and headers in `vercel.json` stay covered by `tests/deploy/vercel.test.ts`.
- **Multi-tab (29):** `data/tabSync.ts` adds a `razai-tabs` BroadcastChannel (`unref`'d in Node, a no-op without BroadcastChannel). A Dexie DBCore middleware announces every committed local write, coalesced per 50 ms by workspace and table. On a `mutated` message, this tab makes its Dexie drop cached live-query results by posting Dexie's own "everything changed" message on `x-storagemutated-1`. Dexie 4 caches live-query results and invalidates them only through its own mutation signals; re-subscribing alone returned stale data. On a `reset` message (Reset Demo, backup restore), this tab releases and reopens the database and shows the "remote-reset" info banner. Tests cover real `BroadcastChannel` delivery, writes made through a raw IndexedDB connection that this tab's Dexie cannot see, a reset, the other workspace being ignored, `QuotaExceededError` (direct and wrapped), `versionchange` from a newer schema, a `blocked` upgrade behind an older open connection, and all banners.
- **Gate (30):** after `npm run build`, no tests are skipped. Before a build, the build-dependent deploy and bundle tests skip, as designed.

### Version 5, tasks 31–33

- **Production verification (31), `https://razai.vercel.app`, serving commit `7705b60`:**
  - The deployed entry chunk `assets/index-ISjyvqvp.js` is identical to the local build of that commit.
  - `/api/health` returns `{"ok":true,"version":"0.3.0"}`. `curl -I /` shows the `vercel.json` CSP, `nosniff`, `strict-origin-when-cross-origin`, `Permissions-Policy`, `X-Frame-Options: DENY`, and HSTS. `/api/health` shows helmet's `default-src 'none'` CSP, COOP/CORP, and `no-referrer`.
  - The live sports search route is `GET /api/media/search?provider=thesportsdb&q=Liverpool`; there is no `/api/leisure/search`, which returns 404 `NOT_FOUND`. It returned HTTP 200 in 0.61 s with Liverpool FC. Upstream, key `123` returns 200 and key `3` returns 403.
  - `POST /api/intake/web` with `http://169.254.169.254/` returns `URL_BLOCKED`.
- **Fast 4G cold start (31), measured with `scripts/browser-qa.mjs`:** Google Chrome 157 through Playwright 1.65, a fresh context, cache disabled, CDP `Network.emulateNetworkConditions` at 1.6 Mbps down, 750 Kbps up, and 150 ms RTT.
  - Cold load to the **Load Demo Student** button: **1.37 s**.
  - Click to Planner with the OVERLOAD badge: **1.35 s** (seeding 414 ms).
  - **Total: 2.72 s**, against a budget of 10 s. 309 KB were transferred.
  - The zero-key walkthrough passed on production: Rebalance → Apply → Undo, `.ics`, the Activity Log deferral and undone entry, live-match pin, Concept Graph with 7 gaps, the Study Assistant cached answer with calibration, `.zip` and JSON exports, and no `/api/ai` request.
- **Findings from the production pass (fixed locally):**
  - **CSP blocked inlined fonts.** Vite inlined three small `@fontsource` subsets and one KaTeX font as `data:font/woff2` URIs, which the production CSP blocks (`font-src 'self'`). This caused 4 console errors; text fell back to system fonts. `vite.config.ts` now never inlines font files (`assetsInlineLimit` returns `false` for `.woff`, `.woff2`, `.ttf`, `.otf`, `.eot`). `tests/deploy/bundle.test.ts` asserts that no built CSS contains `data:font/`.
  - **Horizontal overflow on mobile.** At 390 px the page overflowed by 343 px because of the fixed 264 px sidebar and the non-wrapping header. Below 768 px the navigation is now a 56 px icon rail, the labels are kept for screen readers with `title` tooltips, and the header wraps. Overflow is 0 px at 390, 768, and 1280 px across Curriculum, Planner, Leisure, and Settings.
  - **Verification of the fixes:** a local preview of the fixed build with the `vercel.json` headers applied (`QA_VERCEL_HEADERS=1`) passed every check with zero console errors and zero failed requests. The fixes reach production after the next commit and deploy.
- **Tooling:** `playwright` 1.65.2 is a dev dependency. It uses the installed Chrome (`PW_CHANNEL=chrome`) and downloads no browser. `npm run qa:browser` runs the QA script. `.kiro/settings/mcp.json` configures `@playwright/mcp` (`--isolated --browser chrome`) with no env or secrets. `npm audit` reports 0 vulnerabilities.
- **Kiro configuration (32):** `.kiro/` contains only `specs/`, `steering/`, `hooks/`, and `settings/`, enforced by `tests/core/kiro.test.ts`.
  - **Steering:** `testing.md` (fileMatch, array pattern) and `browser-qa.md` (manual).
  - **Hooks:** `core-tests-on-save`, `server-tests-on-save`, and the user-triggered `security-audit`. They use the same legacy `.kiro.hook` v1 schema (`when`/`then`) as the existing `typecheck-on-save`. Kiro IDE 1.0+ documents a newer `.kiro/hooks/*.json` format and offers an in-IDE upgrade; manual (`userTriggered`) hooks remain supported as legacy hooks.
- **Submission (32):** root `README.md` (judge walkthrough, Frankenstein synthesis, modules, Mermaid architecture, Kiro usage, commands, security) and `docs/DEMO-SCRIPT.md` (a timed 3-minute script). `LICENSE` is MIT.

