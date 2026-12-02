# Razai: 3-Minute Demo Script

**Setup before recording:**
- Use a fresh incognito Chrome window at 1440 × 900, opened on https://razai.vercel.app.
- Have a second window ready with the repository open in Kiro, showing `.kiro/`.
- Add no API key.
- Keep the narration calm and formal, with one idea per shot.

| Time | Screen | Action | Narration |
|---|---|---|---|
| **0:00–0:15** | Razai, empty workspace | Hover the module list. | "A student's semester lives in five disconnected systems: grades, a calendar, lecture sources, flashcards, and recovery. Razai fuses them into one local-first workspace that reacts to itself." |
| **0:15–0:30** | Header | Select **Load Demo Student**. The Planner appears with *Seeded in … ms*. | "No account and no API key. One click generates a Computer Science semester for this week. Everything is stored in the browser." |
| **0:30–0:55** | Academic Planner & Load Balancer | Point at Thursday's **OVERLOAD** badge, hover for the breakdown, then select **Rebalance** and scroll the preview. | "The Cognitive Load Index scores each day against capacity. Thursday has a midterm, a lab deadline, and two lectures: OVERLOAD. The Earliest-Deadline-First rebalancer proposes a diff, with load changes per day." |
| **0:55–1:05** | Planner | Select **Apply**. Thursday drops out of OVERLOAD (to BALANCED). Select **Undo**. | "Nothing changes until I apply, and every change can be undone." |
| **1:05–1:25** | Activity Log | Show the first entry, *Deferred “Film: Oppenheimer” … because Thu … is OVERLOAD*, then the undone rebalance. | "This is the Frankenstein part. The film night was already moved to Sunday, automatically, because Thursday is overloaded. Every cross-module reaction is logged with its cause and an Undo." |
| **1:25–1:40** | Leisure & Recovery → Sports & Fitness | Select **Pin live match** on the basketball fixture and read the notice. | "Pinning a live match protects its slot, reduces that day's study capacity, and moves study onto earlier days, as one undoable entry." |
| **1:40–2:00** | Source Notebook & Recall Lab | Notebook Chat: ask *"successor of a node with two children"*, then select the `[YouTube …]` citation, which highlights the transcript line. Open **Blurting**, hide the source, type one sentence, and compare. | "Offline, cited answers use BM25 over transcripts, PDFs, and notes. Blurting compares what I recall with the source. Missed terms turn red and become Concept Gap signals." |
| **2:00–2:15** | Knowledge Repository & Concept Graph → Concept Graph | Pan across the graph and point at the red nodes and the gap list. | "The Concept Graph links notes, sources, and syllabus topics. Red nodes are gaps: topics with no material, or ones I keep missing, ranked by upcoming assessments." |
| **2:15–2:30** | Any module | Press **Ctrl+J**, select *Examine me on strong induction*, rate **5**, reveal, then select **No, incorrect**. | "The Study Assistant works without a key. It hides the answer until I rate my confidence. A confident wrong answer adds a Concept Gap signal: metacognitive calibration." |
| **2:30–2:50** | Kiro, `.kiro/` | Show the `specs/razai-core` files, then `design.md` §2 (critique) and §5 (P-01 … P-47). Show the `hooks/` list and `settings/mcp.json`. | "Built spec-first in Kiro. The requirements were critiqued, the design defines 47 correctness properties, and a test fails if any property lacks a named test. Steering keeps the language formal and the core pure. Hooks run the core, server, and security suites, and Playwright MCP drives browser QA." |
| **2:50–3:00** | Razai, Settings | Select **Export Markdown (.zip)** and show the download. | "Calendar, Markdown, and backup exports, with no keys inside. Razai: one workspace, many reactions, zero keys." |

**Fallbacks while recording:**
- If the network is slow, the demo still works: only `/api/health` is called.
- If Thursday has already passed this week, the demo automatically uses next week's Thursday.
- To reset between takes, use **Reset Demo** in the header.
