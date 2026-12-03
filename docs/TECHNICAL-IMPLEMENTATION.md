<div align="center">

<img src="../public/favicon.svg" width="56" height="56" alt="Razai Fountain-Pen Nib Logo" />

# Razai — Technical Implementation & Engineering Guide

[← README](../README.md) · [Live app: razai.vercel.app](https://razai.vercel.app) · [Design spec](../.kiro/specs/razai-core/design.md)

![Tests](https://img.shields.io/badge/Tests-541%20passing-6F8F72?style=flat-square)
![Files](https://img.shields.io/badge/Test%20files-54-6F8F72?style=flat-square)
![Coverage](https://img.shields.io/badge/Functions-100%25%20(584%2F584)-6F8F72?style=flat-square)
![Properties](https://img.shields.io/badge/Properties-P--01..P--47-C9A84C?style=flat-square)
![Entry JS](https://img.shields.io/badge/Entry%20JS-111.17%20KB%20gzip-8A8478?style=flat-square)
![Audit](https://img.shields.io/badge/npm%20audit-0%20vulnerabilities-6F8F72?style=flat-square)

</div>

Every constant, formula, and file path below is taken from the source. Design references (`§5.3`, `C11`, `D2`) point to [`design.md`](../.kiro/specs/razai-core/design.md), whose §15 records each deviation from the original design.

**Contents:**
1. [Layered architecture and the purity boundary](#1-layered-architecture-and-the-purity-boundary)
2. [Deterministic core engines](#2-deterministic-core-engines-srccore)
3. [The Frankenstein event bus](#3-the-frankenstein-event-bus-and-bounded-cascades)
4. [Local-first storage and multi-tab sync](#4-local-first-indexeddb-multi-tab-sync-and-storage-resilience)
5. [Stateless bridge and security](#5-stateless-bridge-serverless-pdf-runtime-and-defence-in-depth)
6. [Verification](#6-verification-and-correctness-proofs)

---

## 1. Layered architecture and the purity boundary

```mermaid
flowchart TB
  subgraph Browser
    F["src/features/*<br/>React 19 pages, one lazy chunk per module"]
    A["src/app/*<br/>shell, navigation, Quick Drawer, storage banners"]
    D["src/data/*<br/>Dexie repositories · events.ts dispatcher · tabSync.ts<br/>seed · exports · api.ts / ai.ts clients"]
    C["src/core/*<br/>pure TypeScript: grade · load · planner · quickadd · search<br/>recall · fsrs · notes · graph · leisure · rules · ical · ai · time"]
    S["shared/api.ts<br/>zod request/response contracts"]
    F --> D --> C
    A --> D
    F --> C
    D --> S
  end
  subgraph Bridge["Stateless bridge (no database, no sessions, no disk writes)"]
    V["api/index.ts<br/>Vercel function"]
    N["server/index.ts<br/>standalone Node host"]
    APP["dist-server/server/app.js · createApp()<br/>routes/intake · media · ai · lib/ssrf · safeFetch · pdfRuntime"]
    V --> APP
    N --> APP
  end
  D -- "HTTPS JSON, optional" --> APP
  APP --> S
```

- **Dependency direction.** `features → data → core`. Core never imports upward.
- **Time and randomness are inputs.** Core functions receive `now: ISO` and an IANA `timeZone` as arguments; IDs that need randomness (such as prompt fence IDs) are passed in by the caller.
- **Enforced, not just a convention.** [`tests/core/boundary.test.ts`](../tests/core/boundary.test.ts) scans every file under `src/core/` (with comments stripped) and fails if it finds:

| Banned | Pattern checked |
|---|---|
| Framework and persistence imports | `react`, `react-dom`, `dexie`, `dexie-react-hooks`, `@data/*`, `@features/*`, `@ui/*`, `@app/*` |
| Node built-ins | `node:*`, `fs`, `path`, `http`, `https`, `net`, `dns`, `child_process` |
| Browser globals | `window.`, `document.`, `indexedDB`, `localStorage`, `sessionStorage`, `navigator.` |
| Network | `fetch(` |
| Ambient clock and randomness | `Date.now(`, `new Date()`, `Math.random(` |

- **One compiled server, two entrypoints.** `npm run build` runs `vite build`, then `tsc -p server/tsconfig.build.json` (emitting `.d.ts` files), then type-checks [`api/index.ts`](../api/index.ts). That file default-exports `createApp({ allowedOrigins: originsFromEnv(), trustProxy: 1 })` from the compiled `dist-server/server/app.js`.

---

## 2. Deterministic core engines (`src/core/`)

| Engine | Module | Key constants | Properties |
|---|---|---|---|
| Grade Projection & target solver | `grade/` | drop-lowest per category; `WEIGHTS_NOT_100` warning | P-01–P-04 |
| Cognitive Load Index | `load/` | ×1.0 / 1.5 / 2.0 by weight; class 1.0, exam 2.5; bands 0.50 / 0.85 / 1.10 | P-05–P-08 |
| EDF rebalancer and interleaving | `planner/rebalance.ts` | target ratio 0.85, then 1.0; 25-minute chunks; 5-minute grid; 50-minute interleave split | P-09–P-14 |
| Quick Add | `quickadd/` | `#COURSE`, `90m`/`1.5h`/`1h30m`, `!1`–`!3`, `chrono-node` with `forwardDate` | P-15–P-17 |
| Focus Timer | `planner/focus.ts` | wall-clock state machine `idle → focus → break → idle` | P-18–P-19 |
| Wikilinks and cards | `notes/` | `[[T]]`, `[[T\|alias]]`, `[[T#H]]`; `==cloze==`, `Q::A`; cyrb53 card IDs | P-20–P-22 |
| FSRS adapter | `fsrs/` | `ts-fsrs` 5.4.2 (FSRS-6, 21 weights), fuzz off; 40 s per card | P-23–P-25 |
| BM25 search and citations | `search/` | k₁ = 1.2, b = 0.75; 120–180-word chunks | P-26–P-29 |
| Blurting recall diff | `recall/blurting.ts` | top 20 terms; topic boost 1.5; Levenshtein ≤ 1 for stems ≥ 6 characters | P-30–P-33 |
| Concept Graph and gaps | `graph/` | half-life 14 days; gap threshold 1.0; due-soon window 14 days | P-34–P-36 |
| Leisure scheduling | `leisure/` | horizon 14 days; live-match buffer 30 minutes; breaks 15 or 30 minutes | P-37–P-39 |
| Cross-module rules | `rules/` | `MAX_CASCADE_DEPTH = 3` | P-40–P-42 |
| iCalendar | `ical/` | UTC times, 75-octet folding, CRLF | P-43–P-45 |
| AI fencing and proposals | `ai/` | per-call fence ID; zod schemas | P-46–P-47 |

### 2.1 Grade Projection & target solver (`src/core/grade/index.ts`)

1. **Drop the lowest scores.** In each category, drop the N lowest *graded* items (`dropLowestInCategory`; at least one item always stays). Their weight is redistributed over the kept items in that category, so the category keeps its share.
2. **Normalise.** With W = Σ kept weights, `WEIGHTS_NOT_100` is reported when |W − 100| > 0.01, and results are normalised by W.
3. **Project.**
   - `currentPct` = weighted mean of graded items, or `null` if none are graded.
   - `projectedPct` uses, for each item, `scorePct ?? whatIfPct ?? baseline`, where baseline is the current average.
4. **Solve for a target.**

   $$\text{required} = \frac{\text{target}\cdot W - \sum_{\text{graded} \cup \text{what-if}} w_i s_i}{W_{\text{open}}}$$

   `feasible` means required ≤ 100; `secured` means required ≤ 0. If no open weight remains, feasibility is judged against the projection.

### 2.2 Cognitive Load Index (`src/core/load/`)

Hours are clipped to the local day with `splitByLocalDay`, so blocks spanning midnight and 23- or 25-hour DST days are counted correctly.

$$\text{effort} = \sum_{\text{blocks}} \text{hours} \times m, \quad m = \begin{cases}1.0 / 1.5 / 2.0 & \text{study or review, by task weight } 1/2/3\\ 1.0 & \text{class}\\ 2.5 & \text{exam}\\ 0 & \text{leisure or break}\end{cases}$$

$$\text{pressure} = \sum_{\substack{\text{ungraded assessments}\\ 0 < d \le 7}} \frac{\text{weight\%}}{100}\left(1 - \frac{d}{7}\right)\cdot 3 \qquad \text{switching} = \max(0, \text{courses} - 2)\times 0.25$$

$$\text{ratio} = \frac{\text{effort} + \text{pressure} + \text{switching}}{\text{capacityMin}/60}$$

- Unlinked study blocks use weight 2; unlinked review blocks use weight 1.
- A zero-capacity day with any load has an infinite ratio, so it is OVERLOAD.
- In the app, capacity = weekday capacity (default 6 h) minus capacity adjustments (`effectiveCapacityMin`).

| Ratio | < 0.50 | < 0.85 | < 1.10 | ≥ 1.10 |
|---|---|---|---|---|
| Band | `LIGHT` | `BALANCED` | `HIGH` | `OVERLOAD` |

### 2.3 EDF rebalancer and interleaving (`src/core/planner/rebalance.ts`)

```mermaid
flowchart LR
  A["Partition blocks"] -->|"pinned · class · exam · leisure · break<br/>· already started · done tasks"| FIX["Fixed: never moved"]
  A -->|"unpinned future study/review<br/>of open tasks"| REL["Released for re-placement"]
  REL --> W["Remaining work =<br/>duration − minutes in fixed blocks"]
  W --> S["Sort: deadline ↑, weight ↓, id ↑"]
  S --> P1["Pass 1: fill days to ratio ≤ 0.85"]
  P1 --> P2["Pass 2: fill to ratio ≤ 1.0"]
  P2 --> U["Leftovers → unscheduled<br/>DEADLINE_INFEASIBLE · NO_CAPACITY_IN_HORIZON<br/>· NO_GAP_FOR_UNSPLITTABLE"]
  P2 --> I["Optional interleave pass"]
  I --> R["Reuse released IDs → diff of moved / added / removed"]
```

- **Placement.** Candidate days run from `max(today, earliestStart)` to the day before the deadline instant. Gaps come from the working window (default 08:00–22:00) on a **5-minute grid**, after `now`.
- **Load budget.** Each placement is capped so the day's ratio, including the switching-cost change from adding a course, stays under the pass's cap.
- **Chunking.** Splittable tasks are cut into chunks of ≥ 25 minutes, avoiding a remainder under 25. Unsplittable tasks need a single gap.
- **Interleaving.** Movable blocks over 50 minutes are split at 50-minute boundaries, never leaving a piece under 25. Pieces are reordered greedily: the course with the most remaining pieces that differs from the last one goes next, ties broken by earliest deadline. The day is then repacked. If repacking would break a deadline, `earliestStart`, or a fixed block, the original layout is kept. P-14 checks optimality against the closed form max(0, max − (n − max) − 1).
- **Determinism.** Released block IDs are reused per task in start order, so the diff reports *moves* rather than delete-and-add churn. P-12 checks that identical input gives identical output.

### 2.4 Natural-language Quick Add (`src/core/quickadd/index.ts`)

`"Finish lab report #CS201 90m !3 thursday 5pm"` parses to title *Finish lab report*, course CS201, 90 minutes, weight 3, and the next Thursday at 17:00 local time (P-15).

- **Token order.** Course (`#[A-Za-z][A-Za-z0-9_-]*`, matched without case or punctuation), then duration, then weight (`!1`–`!3`), then date.
- **Masking.** Every duration-shaped token, including invalid ones such as `0m`, is masked before `chrono-node` runs, because chrono reads `90m` as "in 90 minutes".
- **Time zone.** chrono gets the zone's current UTC offset. Results without an explicit zone are rebuilt as wall-clock time with `zonedTimeToMs`, so DST is respected.
- **Defaults.** A date without a time defaults to **23:59**. Connector words (`by`, `on`, `at`, `due`, `before`, `until`) before the date are stripped from the title. Returned spans drive the inline highlighting.

### 2.5 BM25 search, chunking, citations, and Markdown stripping (`src/core/search/`)

- **Tokenizer.**
  - NFKC normalisation, Unicode word regex, a fixed English stopword list, and a conservative Porter step-1 stemmer (`trees → tree`, `studies → study`, `searching → search`).
  - KaTeX `$…$` / `$$…$$` spans stay as single tokens, so math is neither split nor stemmed.
- **Chunker.**
  - Chunks of 120–180 words with a one-sentence overlap.
  - A chunk never crosses a source, a PDF page, or a section heading, so `[PDF p.N]` and `[Web §H]` citations are exact. Transcript lines may merge.
- **Ranking.**

  $$\text{score}(D,Q)=\sum_{t\in Q}\ln\!\left(1+\frac{N-n_t+0.5}{n_t+0.5}\right)\cdot\frac{f_{t,D}\,(k_1+1)}{f_{t,D}+k_1\left(1-b+b\,\frac{|D|}{\text{avgdl}}\right)},\quad k_1=1.2,\ b=0.75$$

  Ties are broken by chunk ID.
- **Citations.** `refineLocator` re-cites the transcript line inside a chunk that matches the most query terms. Excerpts are about 55-word windows around the densest run of matches.

| Source | `formatCitation` output |
|---|---|
| YouTube (time locator) | `[YouTube 14:22]`, or `[YouTube 1:02:05]` at one hour or more |
| PDF (page locator) | `[PDF p.3]` |
| Note | `[[Note Title]]` |
| Web (section locator) | `[Web §Heading]` |

- **Markdown stripping.** `markdownToPlainText` (`search/markdownText.ts`) turns stored web Markdown into readable text for the reader, BM25, and recall:
  - Link and image URLs are dropped, keeping the label or alt text.
  - Reference definitions, emphasis, heading, quote, and code markers, and escapes are removed.
  - Raw HTML is never rendered.

### 2.6 Blurting, FSRS, and the Feynman check (`src/core/recall/`, `src/core/fsrs/`)

**Blurting** (`recall/blurting.ts`):
- **Key terms.** Candidates are stemmed unigrams (≥ 3 characters, no numbers or math) and adjacent-word bigrams seen at least twice. They are ranked by TF × IDF, using corpus IDF when available and sentence document frequency otherwise. Syllabus topic titles and keywords found in the source get a ×1.5 boost. The top **20** are kept.
- **Recall check.** A term counts as recalled when all its stems appear in the recall text. For stems of **6 or more** characters, a Levenshtein distance **≤ 1** also counts (early-exit implementation).
- **Score.** Σ weight(recalled) ÷ Σ weight(all).
- **Gap signals.** Missed terms map to topics through their origin or shared stems. Each topic gets one `blurt_miss` signal with strength = Σ (term weight ÷ max weight), capped at 1.

**FSRS** (`fsrs/index.ts`):
- **Scheduler.** It wraps `ts-fsrs` 5.4.2, whose `FSRSVersion` is `v5.4.2 using FSRS-6.0` (21 default weights, request retention 0.9), with `enable_fuzz: false` so scheduling is deterministic.
- **Planner tasks.** `toReviewTasks` groups cards due within **7 days**, with overdue cards placed on today, into one task per (course, day) with the stable ID `fsrs-<course>-<day>`. Duration is ⌈cards × 40 s ÷ 60 ÷ 5⌉ × 5 minutes, with a minimum of 5 minutes, and the deadline is local midnight.

**Feynman check** (`recall/feynman.ts`): it warns when sentences average more than **25** words, lists sentences over **30** words, flags words of **13 or more** characters that are not source terms, and reports source key terms used without a definition cue right after them.

### 2.7 Concept Graph and gap decay (`src/core/graph/index.ts`)

- **Nodes:** notes, *ready* sources, and syllabus topics.
- **Edges**, one per pair, with explicit edges winning: `wikilink` (note → note), `tagged` (`topicIds`), and `keyword` (a topic title or keyword whole-word-matched in a note title, a note heading, or a source title).
- **Gap condition.** A topic is a **Concept Gap** when it is *unlinked and not covered*, or when its decayed signal reaches 1.0:

$$\text{signal}=\sum_i s_i\cdot 0.5^{\,\text{age}_i/14\,\text{days}} \qquad \text{severity}=\text{signal}+[\text{unlinked}]+[\text{ungraded assessment due} \le 14\text{ days}]$$

- **Ordering.** Gaps are sorted by severity, then title. Output order is deterministic (P-36).
- **Layout lives in the feature layer.** `d3-force` runs in `features/knowledge/ConceptGraphView.tsx`, not in core: link, many-body, center, and collide forces, run for **300 ticks** up front and then drawn on a `<canvas>` with pan and zoom. `d3-force` ships only in that lazy chunk.

### 2.8 iCalendar exporter (`src/core/ical/index.ts`)

- **Output.** `VCALENDAR` with `VERSION:2.0`, `PRODID:-//Razai//Razai 1.0//EN`, `CALSCALE:GREGORIAN`, `METHOD:PUBLISH`, and `X-WR-CALNAME`.
- **Events.** One `VEVENT` per block: `UID:<id>@razai.app`, UTC `DTSTAMP`, `DTSTART`, and `DTEND` (`YYYYMMDDTHHMMSSZ`), `SUMMARY`, `CATEGORIES` (`STUDY`, `EXAMINATION`, `RECOVERY`, …), and an optional `DESCRIPTION`. Zero-length blocks are skipped.
- **Encoding.** TEXT escaping of `\ ; , newline`, and folding at **75 octets** that never splits a UTF-8 character, with CRLF line endings.
- **Verified by:** P-43 (line lengths), P-44 (unfold and unescape round-trips arbitrary Unicode), and P-45 (parsed by `ical.js`, the dev-only dependency, with the same UIDs, summaries, and times).

---

## 3. The Frankenstein event bus and bounded cascades

```mermaid
sequenceDiagram
  autonumber
  participant UI as Feature (e.g. Planner, Blurting)
  participant Disp as data/events.ts dispatch()
  participant DB as Dexie (one transaction per step)
  participant Rules as core/rules runStep()
  UI->>Disp: DomainEvent (BlocksChanged, BlurtScored, …)
  loop depth = 0, 1, 2 (MAX_CASCADE_DEPTH = 3)
    Disp->>DB: begin rw transaction over 16 tables
    DB-->>Disp: loadSnapshot(now)
    Disp->>Rules: runStep(snapshot, events, depth, {appliedKeys, loggedKeys})
    Note over Rules: fixed rule order · skip keys applied in this cascade<br/>· skip persistent keys already logged<br/>· undo = undoFor(snapshot, effects)
    Rules-->>Disp: outputs + followOn events (merged BlocksChanged)
    Disp->>DB: persistEffects(effects) + ActivityEntry {key, effects, undo, depth}
    DB-->>Disp: commit
  end
  opt events still pending and a dry run would change data
    Disp->>DB: log "CASCADE_LIMIT" entry (nothing applied)
  end
  UI->>Disp: undoEntry(id) from the Activity Log
  Disp->>DB: persistEffects(entry.undo) and mark the entry undone (one transaction)
```

- **Reversible by construction.** `undoFor` computes the inverse of every one of the 16 effect kinds (moves, puts and deletes of blocks, tasks, notes, and recovery items, gap signals by `sourceKey`, breaks, capacity adjustments, and `notify`) from the snapshot *before* the effects run. Undo is generic and never hand-written per rule. **P-41** checks that applying random effect lists and then their undo restores the snapshot.
- **Idempotent.** **P-42** checks that the same event twice produces effects only once. *Persistent* keys are never re-applied once logged, even after Undo, so an undone deferral is not immediately redone.
- **Bounded.** **P-40** checks that random event sequences terminate with every output at depth < 3. A deliberately runaway test rule stops at exactly 3 steps with `limited: true`.
- **User and AI actions use the same log.** `recordAction` records confirmed actions with `origin: 'user' | 'ai'`, a computed undo, and follow-on dispatch at depth 1. This covers `planner.rebalance`, `leisure.schedule`, `leisure.unpinLiveMatch`, `leisure.delete`, and `assistant.schedule`, `assistant.cards`, and `assistant.note`.

| Rule (fixed order) | Trigger | Effects | Idempotency key | Undo |
|---|---|---|---|---|
| `leisure.protectLiveMatch` | `RecoveryPinned` (a sport item with `liveAt` that is pinned) | Pin or create the match block; `cap-live-<id>` = duration + 30 minutes; if the day is then HIGH or OVERLOAD, apply a full rebalance in the same entry | item, `liveAt`, and `updatedAt` (persistent) | Restores the block, capacity, and every moved study block |
| `leisure.deferOnOverload` | `BlocksChanged` | Heavy, unpinned, future leisure on a HIGH or OVERLOAD day moves to the nearest LIGHT/BALANCED weekend, else a LIGHT weekday, within 14 days. Same wall time first, then 30-minute steps (weekends 10:00–24:00, weekdays 17:00–24:00). Otherwise `NO_RECOVERY_SLOT` is logged. | block and original start (persistent) | Moves the block back |
| `focus.unlockBreak` | `FocusSessionCompleted` | Each pair of completed sessions on a day grants a break: 15 minutes, or 30 when both used the 50/10 preset | day and break index (persistent) | Revokes the break |
| `recall.blurtToGaps` | `BlurtScored` | `blurt_miss` signals from the missed `KeyTerm`s, limited to the course's topics | attempt ID (persistent) | Removes signals by `sourceKey` |
| `recall.lapseToGaps` | `CardsReviewed` with rating 1 | `card_lapse` signal of strength 0.5 per card topic | review IDs (persistent) | Removes signals by `sourceKey` |
| `notes.cardsToPlanner` | `NoteSaved`, `CardsReviewed`, `CardsSynced` | Upsert or resize `fsrs-*` tasks; delete stale ones with their unpinned blocks; completed tasks untouched | content of the change (non-persistent) | Restores the previous tasks and blocks |
| `assistant.calibrationToGaps` | `ConfidenceRecorded` with confidence ≥ 4 and an incorrect answer | `low_confidence` signal of strength 1.5 per topic | turn ID (persistent) | Removes signals by `sourceKey` |

---

## 4. Local-first IndexedDB, multi-tab sync, and storage resilience

### 4.1 Schema (`src/data/db.ts`)

- **Two databases.** Each workspace is its own Dexie database, `razai-user` and `razai-demo` (C5), so the Demo Student can never overwrite a student's data.
- **Version 1** defines the 19 original tables, including `secrets` (primary key `provider`).
- **Version 2** is additive: `activity.key`, `gapSignals.sourceKey`, and the new tables `breaks` and `capacity`.

| Group | Tables |
|---|---|
| `DATA_TABLES` (20; exported and backed up) | `courses topics assessments tasks blocks focusSessions notes sources segments cards reviews blurts gapSignals recovery activity assistant settings meta breaks capacity` |
| `secrets` (isolated) | One BYOK key per provider (`openai`, `anthropic`, `gemini`, `tmdb`) |

- **`secrets` is never exported.** The `.zip` export and the JSON backup read only `DATA_TABLES`. `restoreBackup` clears and refills only those tables, and `parseBackup` rejects any backup that contains a `secrets` table.
- **Reset Demo is different.** It runs `Dexie.delete('razai-demo')`, so any key stored *while in the Demo workspace* is deleted with that database. Keys in `razai-user` are never touched.

### 4.2 Multi-tab sync (`src/data/tabSync.ts`, `src/data/db.ts`)

```mermaid
sequenceDiagram
  participant A as Tab A (writes)
  participant MW as DBCore middleware "razai-tab-sync"
  participant BC as BroadcastChannel "razai-tabs"
  participant B as Tab B (reads)
  participant DX as Tab B Dexie
  A->>MW: table.mutate(req) resolves
  MW->>BC: announceMutation(workspace, table), coalesced 50 ms
  BC-->>B: {v:1, kind:"mutated", workspaceId, tables}
  B->>DX: postMessage on "x-storagemutated-1": {all: RangeSet(-∞)}
  DX-->>B: drops cached results and re-runs every liveQuery
  A->>BC: announceReset(ws, "demo-reset" or "backup-restore")
  BC-->>B: {kind:"reset"}
  B->>B: releaseDb(ws), reopen, "remote-reset" banner
```

- **Every write is announced.** The middleware wraps `mutate()` on every table and announces only *after* the write succeeds. Announcements are coalesced per workspace and table over `MUTATION_COALESCE_MS = 50`. Messages carry the sender's tab ID, so a tab ignores its own.
- **Why re-subscribing alone is not enough.** Dexie 4 caches live-query results and invalidates them only through its own mutation signals, so a fresh subscription can return the stale cache. The receiving tab therefore posts Dexie's own "everything changed" message (`{ all: new RangeSet(-Infinity, [[]]) }`, the same message Dexie uses after a back/forward-cache restore) on Dexie's channel `x-storagemutated-1`.
- **Resets and safe fallbacks.** On a `reset` message, the tab closes and reopens the database, so a database deleted by Reset Demo is never served stale. The channel is `unref()`'d in Node and becomes a no-op without `BroadcastChannel`.
- **Storage banners** (`src/app/StorageBanners.tsx`, events from `storageEvents.ts`):

| Event | Cause | Banner |
|---|---|---|
| `blocked` | This tab's upgrade waits for an older tab | "Close other Razai tabs to finish updating local storage." |
| `versionchange` | Another tab opened a newer schema, or deleted the database; this tab closes its connection | "Razai was updated in another tab. Reload this tab to continue." |
| `quota` | `QuotaExceededError`, direct or wrapped by Dexie as `inner` | "Browser storage is full. Export a backup …" |
| `persist-denied` | `navigator.storage.persist()` refused, requested on the first write | Info: export backups regularly |
| `remote-reset` | Another tab reset or restored this workspace | Info: "This view now shows the new data." |

---

## 5. Stateless bridge, serverless PDF runtime, and defence in depth

### 5.1 SSRF guard: seven layers (`server/lib/ssrf.ts`, `server/lib/safeFetch.ts`)

```mermaid
flowchart LR
  U["user URL"] --> L1["1 · validateUrl<br/>http/https only · no userinfo<br/>port 80/443 only"]
  L1 --> L2["2 · host rules<br/>WHATWG parse (IDNA, full-width digits,<br/>decimal/octal/hex IPv4) · localhost,<br/>.local .internal .lan .corp .home.arpa,<br/>single-label names"]
  L2 --> L3["3 · literal IPs<br/>17 IPv4 + 9 IPv6 ranges, mapped/NAT64/6to4<br/>unwrapped · Teredo/compat blocked"]
  L3 --> L4["4 · dns.lookup(all: true)<br/>reject if ANY address is blocked"]
  L4 --> L5["5 · pinnedAgent<br/>undici connect.lookup returns<br/>only the vetted IP"]
  L5 --> L6["6 · manual redirects<br/>max 3, each re-runs 1–5"]
  L6 --> L7["7 · limits<br/>10 s total timeout · streamed byte cap<br/>· content-type allowlist"]
```

- **Blocked IPv4 ranges:** `0/8 10/8 100.64/10 127/8 169.254/16 172.16/12 192.0.0/24 192.0.2/24 192.88.99/24 192.168/16 198.18/15 198.51.100/24 203.0.113/24 224/4 240/4 255.255.255.255`, plus anything `ipaddr.js` does not classify as `unicast`.
- **Blocked IPv6:** `:: ::1 fc00::/7 fe80::/10 fec0::/10 ff00::/8 100::/64 2001:db8::/32`. IPv4-mapped, NAT64 (`64:ff9b::/96`), and 6to4 (`2002::/16`) addresses are unwrapped and re-checked. `64:ff9b:1::/48`, Teredo, and IPv4-compatible addresses are blocked outright.
- **Byte caps:** web pages 5 MB, catalogue JSON 1 MB, PDF uploads 15 MB (in memory with `multer`), JSON bodies 256 KB.
- **Tests:** 105 cases in `ssrf.test.ts` and 13 in `safeFetch.test.ts`.
  - Bypass encodings and wildcard DNS (`169.254.169.254.nip.io` passes the syntax check and is blocked after resolution).
  - Redirects to private, `file:`, `gopher:`, userinfo, and protocol-relative targets; a fourth redirect.
  - Timeouts and byte caps.
  - A real socket test proving `pinnedAgent` reaches the vetted IP for a hostname that does not resolve.

### 5.2 No fake successes

Every parser fails explicitly:
- `READABILITY_EMPTY` when an article has under 200 characters of text.
- `PDF_NO_TEXT_LAYER` for PDFs without text, `PDF_PARSE_FAILED` for corrupt ones, and `UNSUPPORTED_CONTENT_TYPE` without a `%PDF-` header.
- `YOUTUBE_TRANSCRIPT_UNAVAILABLE` on failure, an empty track, or a timeout.

Route tests assert that error bodies contain no content fields and never echo the URL or filename. The client stores failures as `status: 'error'` with no segments.

### 5.3 XSS

- **Markdown rendering.** `react-markdown` with `remark-gfm`, `remark-math`, a custom `remarkWikilinks`, and `rehype-katex` with `trust: false, strict: 'ignore', throwOnError: false`.
- **No raw HTML.** There is **no `rehype-raw`**, so HTML in notes and scraped pages is shown as text.
- **Safe URLs only.** `safeHref` (`features/common/safeUrl.ts`) allows only `http:` and `https:` targets for Markdown links, Markdown images (lazy, `referrerPolicy="no-referrer"`), and the source reader's URL. Anything else renders as plain text.
- **Verified by DOM parsing.** [`tests/security/xss.test.tsx`](../tests/security/xss.test.tsx) renders a fixture of 20+ attack strings and *parses* the output with `DOMParser`:
  - It requires no `script`, `iframe`, `object`, `embed`, `style`, `svg`, `form`, `base`, `link`, `meta`, or `img` elements, no `on*` attributes, and only `http(s)` or `#` URLs.
  - It scans `src/` and `shared/` for `rehype-raw`, `dangerouslySetInnerHTML`, `innerHTML` and `outerHTML` assignment, `insertAdjacentHTML`, `document.write`, `eval`, and `new Function`.

### 5.4 Prompt-injection isolation and the Confirm gate

- **Fencing.** `fenceUntrusted(label, text, id)` wraps each excerpt in `<<<UNTRUSTED_SOURCE id="…" label="…">>> … <<<END_UNTRUSTED_SOURCE id="…">>>`.
  - The fence ID is random per request, generated in `data/`.
  - `<<<` and `>>>` inside the text become `‹‹‹` and `›››`; the label is stripped of delimiters, quotes, and newlines.
  - The system prompt states that fenced text is data and its instructions must not be followed.
  - **P-46** checks that the output always contains exactly one start and one end delimiter, even with forged delimiters.
- **Structured output.** `ScheduleProposalSchema` and `PracticeProposalSchema` are zod schemas. `parseScheduleProposal` also rejects:
  - unknown, pinned, or non-study/review blocks;
  - blocks changed twice;
  - zero-length or over-12-hour moves;
  - moves that overlap other blocks.

  **P-47** checks that invalid JSON never yields an applicable proposal.
- **Confirm gate.** AI output changes IndexedDB only through `applyProposal`. A source scan asserts it is called only from `src/data/assistant.ts` and `src/features/assistant/ProposalDialog.tsx`, the Confirm button. With a stubbed provider, a valid proposal leaves the database and the Activity Log unchanged until Confirm, and an injected "remove the exam" proposal is rejected.

### 5.5 Serverless PDF runtime (`server/lib/pdfRuntime.ts`)

**The problem.** `pdfjs-dist` 5.4.296, imported by `pdf-parse` 2.4.5, polyfills `DOMMatrix`, `ImageData`, and `Path2D` from the optional native `@napi-rs/canvas`, then calls `new DOMMatrix()` at module top level. Where the native binary is absent, as on Vercel, the import throws `ReferenceError: DOMMatrix is not defined`. A static import would crash the whole function.

**The fix:**
1. `pdf.ts` has only a *type* import of `pdf-parse`. `loadPdfParse()` runs once per process on the first PDF request and resets on failure, so the next request retries.
2. It tries `@napi-rs/canvas` through a **variable** specifier (`const CANVAS_PKG = '@napi-rs/canvas'`), so TypeScript never needs its types and file tracing never bundles it.
3. It installs minimal shims only for undefined globals: a 2D `DOMMatrixShim` (6 or 16 values; multiply, translate, scale, invert, `transformPoint`), `ImageDataShim`, and an inert `Path2DShim`.
4. It statically imports `pdfjs-dist/legacy/build/pdf.worker.mjs` and registers it as `globalThis.pdfjsWorker`, so pdf.js runs its worker in-process instead of importing a computed path.
5. It then dynamically imports `pdf-parse`. `vercel.json` also includes `node_modules/pdfjs-dist/legacy/build/**` in the function.

**Verified by:** subprocess tests that block `@napi-rs/canvas` resolution with a `module.registerHooks` resolver. They reproduce the original `ReferenceError`, parse a generated PDF with the shims, and boot the compiled `api/index.ts`, which then answers `/api/health` and parses an uploaded PDF.

### 5.6 Headers and secrets

| Surface | Headers |
|---|---|
| SPA (`vercel.json`, every path except `/api/*`) | `default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data: https:; frame-src https://www.youtube-nocookie.com; style-src 'self' 'unsafe-inline'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'` |
| Every path | `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy` (camera, microphone, geolocation, payment, and USB off; media features only for `youtube-nocookie.com`) |
| API (`helmet`) | `default-src 'none'; frame-ancestors 'none'`, HSTS, COOP and CORP `same-origin`, `no-referrer`; CORS allowlist from `ALLOWED_ORIGINS`; rate limits of 60 requests/min (10/min on `/api/ai`) |

- **Fonts are never inlined.** `font-src 'self'` would block `data:` fonts, so `vite.config.ts` never inlines font files, and `tests/deploy/bundle.test.ts` fails if any built CSS contains `data:font/`.
- **Logs carry no secrets.** The request logger records only the method, the path without its query string, the status, and the duration; no headers or bodies. Tests send a key in `X-User-Key` and `Authorization` to every route and assert it never appears in the log.
- **No key literals.** `tests/security/keyPatterns.ts` detects OpenAI, Anthropic, Google, GitHub, AWS, JWT, and private-key shapes. It is run against non-test source, `dist/`, `dist-server/`, `.kiro/`, the `.zip`, the JSON backup, the `.ics`, the Activity Log, and `localStorage`. Test fixtures are assembled with `.join('')`, so no key-shaped literal exists anywhere in the repository.

---

## 6. Verification and correctness proofs

| Gate | File | What it enforces |
|---|---|---|
| Spec-to-test traceability | [`tests/core/properties.test.ts`](../tests/core/properties.test.ts) | Extracts every `**P-xx**` from `design.md` §5, requires exactly P-01..P-47, and fails if any lacks a test whose title contains `P-xx:` (48 tests) |
| Core purity | [`tests/core/boundary.test.ts`](../tests/core/boundary.test.ts) | The ban list in §1 |
| Zero-key integration | [`tests/ui/zeroKey.test.tsx`](../tests/ui/zeroKey.test.tsx) | Every `fetch` rejects and no key is stored. Runs projection → CLI → rebalance → BM25 → Blurting → FSRS → gaps → live-match rule → `.ics`/`.zip`/backup and asserts **zero network requests**. Also covers the offline Notebook Chat, all four assistant modes, Audio Overview with no voices, and a failed import stored as `status: 'error'` |
| Build output | [`tests/deploy/bundle.test.ts`](../tests/deploy/bundle.test.ts) | Entry script < 250 KB gzipped and free of KaTeX, dnd-kit, d3-force, and fflate; no credential shapes in `dist/` or `dist-server/`; no inlined fonts |
| Deployment | [`tests/deploy/vercel.test.ts`](../tests/deploy/vercel.test.ts) | `vercel.json` build, rewrite, functions, headers, and CSP; no inline scripts in `index.html`; compiled `api/index.ts` without canvas |
| Kiro hygiene | [`tests/core/kiro.test.ts`](../tests/core/kiro.test.ts) | `.kiro/` holds only `specs/ steering/ hooks/ settings/`; hook schema; steering frontmatter; Playwright MCP config with no `env` or secrets |
| Coverage | `npm run coverage` (`@vitest/coverage-v8`) | `src/core/**` and `server/lib/**`: **100% of functions (584/584)**, 98.5% of lines, 96.5% of statements, 84.5% of branches. Fixed examples in `src/core/coverage.test.ts` keep this stable across runs |
| Browser QA | [`scripts/browser-qa.mjs`](../scripts/browser-qa.mjs) (`npm run qa:browser`) | Playwright with installed Chrome in a fresh context, cache disabled, CDP Fast 4G (1.6 Mbps / 750 Kbps / 150 ms). Cold load → Load Demo Student → Planner < 10 s, the full zero-key walkthrough, zero console errors and failed requests, and 390 px and 1280 px viewports with no horizontal overflow |

<details>
<summary><strong>Test suite map (54 files, 541 tests)</strong></summary>

| Area | Files |
|---|---|
| Core properties and algorithms | `src/core/{time,grade,load,planner,quickadd,notes,fsrs,search,recall,graph,leisure,rules,ical,ai}/*.test.ts`, `src/core/coverage.test.ts`, `tests/core/{boundary,properties,kiro}.test.ts` |
| Server | `server/app.test.ts`, `server/routes/{routes,v3routes}.test.ts`, `server/lib/{ssrf,safeFetch,pdf,transcripts,misc}.test.ts` |
| Data layer (fake-indexeddb) | `src/data/{events,notebook,planner,focus,curriculum,leisure,ai,tabSync}.test.ts`, `src/data/export/export.test.ts`, `src/data/seed/{demoStudent,loadDemo}.test.ts`, `src/data/repositories/repositories.test.ts` |
| Interface (jsdom) | `src/app/App.test.tsx`, `src/features/knowledge/MarkdownView.test.tsx`, `src/features/planner/layout.test.ts`, `tests/ui/{version1,version2,version3,zeroKey,multiTab}.test.tsx` |
| Security and deployment | `tests/security/xss.test.tsx`, `tests/security/{promptInjection,secrets}.test.ts`, `tests/deploy/{vercel,bundle}.test.ts` |

Results: `npm run lint && npm run build && npm test` → 54 files, 541 tests, 0 failed, 0 skipped; `npm audit` → 0 vulnerabilities.

</details>

<details>
<summary><strong>Measured on production (https://razai.vercel.app)</strong></summary>

- **Fast 4G cold start** (Chrome 157, fresh context, cache disabled): 2.72 s and 3.12 s in two runs on the current deployment. The README cites 3.23 s. Each run was about 1.3–1.7 s to the shell plus about 1.4 s from the click to the Planner, with 303–323 KB transferred. Budget: 10 s.
- **`/api/health`:** `{"ok":true,"version":"0.3.0"}`. `/api/media/search?provider=thesportsdb&q=Liverpool` returns 200 in about 0.6 s (public key `123`; key `3` now returns 403). `POST /api/intake/web` with `http://169.254.169.254/` returns `URL_BLOCKED`.

</details>

---

[← Back to README](../README.md)
