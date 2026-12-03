<div align="center">

<img src="public/favicon.svg" width="72" height="72" alt="Razai Fountain-Pen Nib Logo" />

# Razai

> **NotebookLM + Google Calendar + Anki + Trakt — stitched into one local-first workspace that reschedules your film night when your midterm week overloads.**

An integrated academic and cognitive workspace for university students.

[![Live App](https://img.shields.io/badge/Live%20App-razai.vercel.app-C9A84C?style=flat-square)](https://razai.vercel.app)
[![Track](https://img.shields.io/badge/Track-Kiroween%202026%20%E2%80%94%20Student%20%2B%20Frankenstein-2A2A2A?style=flat-square)](#the-problem-and-the-frankenstein-synthesis)
[![Zero-Key Ready](https://img.shields.io/badge/Zero--Key%20Ready-No%20Account%20or%20API%20Key%20Required-6F8F72?style=flat-square)](#for-judges-zero-key-walkthrough)
[![Tests](https://img.shields.io/badge/Tests-541%20Passing%20(54%20Files)-6F8F72?style=flat-square)](#run-locally)
[![Coverage](https://img.shields.io/badge/Coverage-100%25%20Core%20%26%20Server%20Functions%20(584%2F584)-6F8F72?style=flat-square)](#by-the-numbers)
[![Audit](https://img.shields.io/badge/Audit-0%20Vulnerabilities-6F8F72?style=flat-square)](#security)
[![License](https://img.shields.io/badge/License-MIT-8A8478?style=flat-square)](LICENSE)
[![Technical Deep Dive](https://img.shields.io/badge/Deep%20Dive-Technical%20Implementation%20Guide-C9A84C?style=flat-square)](docs/TECHNICAL-IMPLEMENTATION.md)

</div>

> [!TIP]
> **Technical deep dive:** [`docs/TECHNICAL-IMPLEMENTATION.md`](docs/TECHNICAL-IMPLEMENTATION.md) explains how each engine, guard, and test works, with exact constants taken from the code.
>
> - **Spec-to-test enforcement:** every correctness property P-01..P-47 in `design.md` must have a matching test, or the suite fails.
> - **Cross-module rule bus:** idempotent rules (each effect applied once per Activity Log key), cascades capped at `maxDepth = 3`, and a generic undo for every effect.
> - **Server and client guards:** 7-layer DNS-pinned SSRF protection (105 test cases), DOM-parsed XSS tests, and a Confirm gate before any AI-proposed change.
> - **Runtime and storage:** a `DOMMatrix`-shimmed serverless PDF runtime, and multi-tab sync through a Dexie DBCore middleware.

---

## For judges: zero-key walkthrough

1. Open **https://razai.vercel.app** in a fresh (incognito) window.
2. Select **Load Demo Student** (top right). A Computer Science semester is generated for the current week. On Chrome's Fast 4G profile, the Planner renders about 3.2 s after a cold load on https://razai.vercel.app (budget: < 10 s).
3. Everything below works with no API key and no sign-in. Data stays in your browser (IndexedDB).

| Try this | Where | What happens |
|---|---|---|
| The overloaded Thursday | Academic Planner & Load Balancer | Thursday shows **OVERLOAD**. Select **Rebalance**, review the diff, **Apply**, then **Undo**. |
| The automatic cascade | Activity Log | The heavy film on Thursday evening was already **deferred to Sunday** because Thursday is overloaded. **Undo** puts it back. |
| Pin a live match | Leisure & Recovery → Sports & Fitness | Pinning the basketball fixture protects its slot, cuts that day's capacity, and moves study elsewhere. |
| Cited answers offline | Source Notebook & Recall Lab → Notebook Chat | Ask "What is the successor of a node with two children?". Citations such as `[YouTube 8:30]` jump to the exact transcript line. |
| Blurting | Source Notebook & Recall Lab → Blurting | Recall a source from memory; missed terms turn red and become **Concept Gap** signals. |
| Concept Gaps | Knowledge Repository & Concept Graph → Concept Graph | Red nodes are uncovered or repeatedly missed syllabus topics. |
| Study Assistant | `Ctrl+J` anywhere | Cached demo answers for all four modes, hidden until you rate your confidence (1–5). |
| Exports | Planner → **Export .ics**; Settings → **.zip** and **JSON backup** | Calendar, Markdown workspace, and backup. API keys are never exported. |

---

## By the numbers

- **47** machine-enforced correctness properties (P-01 to P-47): a test fails if any property in `design.md` lacks a named `P-xx:` test.
- **100%** function coverage across `src/core/**` and `server/lib/**` (584/584).
- **111.17 KB** gzipped entry JS (budget 250 KB); every heavy library loads lazily.
- **3.23 s** verified cold start → Load Demo Student → Planner on Chrome Fast 4G against production (budget 10 s).

---

## The problem, and the Frankenstein synthesis

A student's semester lives in five systems that never talk to each other: a grade spreadsheet, a calendar, a folder of lecture videos and PDFs, a flashcard app, and whatever they do to recover. The cost is invisible until a Thursday has a midterm, a lab deadline, two lectures, and a film night all at once.

Razai stitches those systems into one body. Each module stays a specialist with its own deterministic algorithm, and a **cross-module event bus** makes them react to each other:

- An **overloaded day** (Cognitive Load Index) **defers heavy leisure** to a weekend recovery slot.
- **Pinning a live match** reduces that day's capacity, and the **EDF rebalancer** front-loads study onto earlier days.
- **Two completed focus sessions** unlock a **Recovery Break**.
- **Blurting misses**, **flashcard lapses**, and **confident wrong answers** become **Concept Gap** signals.
- **Due flashcards** (FSRS) become **Planner tasks**.

Every reaction is written to the **Cross-Module Activity Log** with its cause and an **Undo**. Rules are pure functions with idempotency keys and a cascade depth limit of 3, so they cannot loop.

It is **local-first**: all user data is in IndexedDB, and the server is a thin, stateless bridge for things a browser cannot do (cross-origin fetching, PDF parsing, an optional bring-your-own-key AI proxy).

---

## Modules

| Module | What it does | Core algorithm (`src/core/`) |
|---|---|---|
| **Curriculum & Assessment** | Courses, syllabus topics, weighted assessments, **Grade Projection & What-If**, target-grade solver, Concept Gaps per course | `grade`, `graph` |
| **Academic Planner & Load Balancer** | Week grid with drag and drop, natural-language Quick Add (`#CS201 90m !3 thursday 5pm`), **Cognitive Load Index** (`LIGHT · BALANCED · HIGH · OVERLOAD`), **EDF Auto-Rebalancer** with interleaving, Focus Timer with a "next micro-step" prompt, `.ics` export | `load`, `planner`, `quickadd`, `ical` |
| **Source Notebook & Recall Lab** | YouTube transcripts, PDFs, web articles, and notes; **BM25** Notebook Chat with citations; **Blurting**; **FSRS** review; SQ3R; Feynman Workbench; Audio Overview (Web Speech) | `search`, `recall`, `fsrs`, `notes` |
| **Knowledge Repository & Concept Graph** | Markdown + KaTeX notes with `[[wikilinks]]`, backlinks, `==cloze==` and `Q::A` flashcards; force-directed **Concept Graph** with red Concept Gap nodes | `notes`, `graph` |
| **Leisure & Recovery** | Films and series, books, podcasts, sport and workouts, games and anime; load-aware scheduling, live-match pinning, Recovery Breaks | `leisure` |
| **Study Assistant** | *Socratic Examiner*, *Concept Simplifier*, *Practice Generator*, *Schedule Advisor*; Metacognitive Confidence Calibration; every proposed change needs **Confirm** | `ai` |
| **Cross-Module Activity Log** | Every automatic and confirmed change, with its cause, filter by module, and per-entry Undo | `rules` |
| **Workspace & Privacy Settings** | Separate Demo and personal workspaces, capacity and working hours, optional per-provider keys (stored only in this browser), `.zip` / JSON export and import | — |

**Without a key**, every AI feature has a deterministic fallback:
- Notebook Chat returns ranked, cited excerpts.
- The Socratic Examiner asks questions from your own flashcards on your weakest topics.
- The Practice Generator writes cloze questions from key terms.
- The Schedule Advisor gives rule-based advice and proposes the rebalancer's moves.

---

## Architecture

Full engineering detail, including the data flow, rule bus, storage layer, and security model, is in the [Technical Implementation Guide](docs/TECHNICAL-IMPLEMENTATION.md).

```mermaid
flowchart LR
  subgraph Browser["Client SPA (React 19 + Vite)"]
    UI["Feature modules<br/>(8 lazy-loaded routes)"]
    Core["src/core<br/>pure algorithms<br/>grade · CLI · EDF · FSRS · BM25<br/>Blurting · graph · rules · iCal · AI fencing"]
    Bus["Event dispatcher<br/>rules · Activity Log · Undo"]
    DB[("IndexedDB via Dexie<br/>razai-user / razai-demo<br/>+ multi-tab sync")]
    UI --> Core
    UI --> Bus --> Core
    Bus --> DB
    UI <--> DB
  end
  subgraph Bridge["Stateless bridge: Express on Vercel /api/*"]
    Intake["/api/intake/web · /pdf<br/>SSRF guard · Readability · pdf-parse"]
    Media["/api/media/youtube · /search<br/>transcripts · keyless catalogues"]
    AI["/api/ai/chat<br/>optional BYOK stream proxy"]
  end
  UI -- "HTTPS JSON (optional)" --> Intake & Media
  UI -- "X-User-Key (only if you add one)" --> AI
  Intake --> Web(("Public web pages / PDFs"))
  Media --> Ext(("YouTube · Open Library · iTunes<br/>Jikan · TheSportsDB · TMDb (BYOK)"))
  AI --> LLM(("OpenAI · Anthropic · Gemini"))
```

- **Stateless server:** no database, no sessions, no disk writes. Two entrypoints share one compiled app: `server/index.ts` for any Node host, and `api/index.ts` for Vercel.
- **Small first load:** the entry chunk is **111.17 KB gzipped**. KaTeX, drag and drop, d3-force, chrono-node, zod, fflate, and the demo fixtures load only when a module needs them.

---

## How Kiro was used

For how the spec's properties are enforced by tests and checked by hooks, see [Verification in the Technical Implementation Guide](docs/TECHNICAL-IMPLEMENTATION.md#6-verification-and-correctness-proofs).

The project was built spec-first with Kiro. Everything is in [`.kiro/`](.kiro):

- **Specs:** [`requirements.md`](.kiro/specs/razai-core/requirements.md) → [`design.md`](.kiro/specs/razai-core/design.md) → [`tasks.md`](.kiro/specs/razai-core/tasks.md).
  - The design starts with a critique of the requirements (18 gaps, C1–C18, each with a resolution) and a decision log (D1–D9).
  - It defines **47 correctness properties, P-01 to P-47**, for every algorithm (for example *P-11: scheduled plus unscheduled minutes equal the required minutes for every task*).
  - All 33 tasks across five versions trace back to requirements, design sections, and properties. §15 records every implementation deviation.
- **Traceability is enforced:** `tests/core/properties.test.ts` reads P-01 to P-47 from `design.md` and fails if any property lacks a test titled `P-xx:`.
- **Steering:**
  - `product.md` (always): formal module names, zero-key guarantee, visual system.
  - `architecture.md` (always): stack, security invariants, verification gate, commit policy.
  - `testing.md` (on test and core files): projects, coverage, offline and security test rules.
  - `browser-qa.md` (manual): release checklist.
- **Hooks:**
  - Typecheck and test on save.
  - Core tests when `src/core/**` changes.
  - Server and SSRF tests when `server/**` changes.
  - An on-demand security audit (`tests/security`, `tests/deploy`, `npm audit`).
- **MCP:** `.kiro/settings/mcp.json` configures **Playwright MCP** for live browser inspection. The same checks run headless with `npm run qa:browser`.

---

## Run locally

Requires Node 22.12 or later.

```bash
npm install
npm run dev:server    # API on http://localhost:8787 (optional: only for imports, catalogue search, BYOK AI)
npm run dev           # app on http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm run lint` | `tsc --noEmit` for the app, tooling, and server |
| `npm run build` | Vite SPA → `dist/`, server → `dist-server/`, then type-checks `api/index.ts` |
| `npm test` | Vitest: `core`, `server`, and `ui` projects (541 tests across 54 files) |
| `npm run coverage` | Coverage for `src/core/**` and `server/lib/**` (100% of functions) |
| `npm run qa:browser` | Chrome with Fast 4G: cold start and full zero-key walkthrough (`BASE_URL=…`) |

**Release gate:** `npm run lint && npm run build && npm test` with 0 failures, 0 skipped tests, and `npm audit` at 0 vulnerabilities.

**Deploy:** `vercel.json` builds with `npm run build`, serves `dist/`, and routes `/api/*` to `api/index.ts`. Set `ALLOWED_ORIGINS` to the deployment URL. A standalone server runs with `npm run start:server` (env vars `PORT`, `ALLOWED_ORIGINS`, `TRUST_PROXY`).

---

## Security

| Concern | Control | Verified by |
|---|---|---|
| **SSRF** | Scheme, port, and userinfo checks. DNS resolution where *every* address must be public (private, loopback, link-local, CGNAT, ULA, IPv4-mapped, NAT64, 6to4). Connection pinned to the vetted IP. Max 3 redirects, each re-validated. 10 s timeout and size caps. | 100+ cases, including encoded IPs, IDN digits, and wildcard DNS (`*.nip.io`) |
| **No fake successes** | Failed PDF, transcript, or page extraction returns a structured error; nothing is ever analysed from a bare URL or filename. | Route tests assert errors carry no content |
| **XSS** | No `rehype-raw` or `dangerouslySetInnerHTML`. KaTeX `trust: false`. Only `http(s)` links and images. | Malicious-Markdown fixture checked as a parsed DOM |
| **Prompt injection** | Every untrusted excerpt in its own `<<<UNTRUSTED_SOURCE>>>` fence, with forged delimiters neutralised. AI output is validated (zod), and changes apply only after **Confirm**, with Undo. | Fencing tests for all prompt builders; Confirm-gate tests with a stubbed provider |
| **Secrets** | Bring your own key: one per provider, stored only in IndexedDB `secrets`. Never in exports, the Activity Log, `localStorage`, or server logs. No developer keys anywhere. | Key-pattern scans of source, `dist/`, exports, and logs |
| **Headers** | SPA: strict CSP (`script-src 'self'`, `frame-src https://www.youtube-nocookie.com`), `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options: DENY`. API: helmet with `default-src 'none'`, a CORS allowlist, and rate limits (60/min, 10/min for AI). | `tests/deploy/vercel.test.ts`, `server/app.test.ts`, live `curl -I` |

---

## License

[MIT](LICENSE) © 2026 Razai Contributors
