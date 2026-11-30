# Razai — Integrated Academic & Cognitive Workspace (Requirements)

## Overview
Razai is a local-first web application that unifies four disconnected student workflows—**Curriculum & Assessment**, **Academic Planner & Load Balancer**, **Source Notebook & Recall Lab / Concept Graph**, and **Leisure & Recovery**—into a single coordinated system.

## Version 1 — Skeleton, Academic Core & Planner
1. **Demo Student Mode:** A 1-click "Load Demo Student" action seeds a realistic Computer Science semester (courses, assessments, tasks with an overloaded Thursday, Markdown notes, YouTube/PDF sources, and leisure/sports entries) into `IndexedDB`.
2. **Curriculum & Assessment:** Users can create/manage courses, toggle syllabus topics, track weighted assignments, and run live **Grade Projection & What-If** calculations.
3. **Academic Planner & Load Balancer:**
   - Drag-and-drop weekly schedule grid.
   - Natural-language quick-add parser (`chrono-node` + `#course` / `90m` / `!1-3` weight tokens).
   - **Cognitive Load Index (CLI)** scoring daily workload (`LIGHT | BALANCED | HIGH | OVERLOAD`).
   - **Deterministic Auto-Rebalancer** (Earliest Deadline First + daily capacity bin-packing) with an **Interleaved Study Block** toggle.
4. **Focus Timer + Zeigarnik Hook:** Built-in `25/5` or `50/10` Pomodoro timer that prompts a 1-line *"Next micro-step"* note when a session ends.
5. **Markdown + KaTeX Workspace:** Reader/editor supporting `[[wikilinks]]`, code blocks, and LaTeX math.

## Version 2 — Source Notebook, YouTube, Active Recall & Concept Graph
1. **Multi-Source Notebook:** Ingest YouTube lecture URLs (English-first transcripts + `[MM:SS]` timestamps), PDFs (`pdf-parse` v2), Web URLs (`Readability` + `turndown` + SSRF guard), and Markdown notes.
2. **Source-Grounded Notebook Chat:** Scoped Q&A with clickable inline citations (`[YouTube 14:22]`, `[PDF §3]`, `[[Note]]`), falling back to local BM25 ranked excerpts when no API key is configured.
3. **Active Recall & Psychology Lab:**
   - **Blurting Mode:** Hide source → blank-page recall → deterministic keyword/BM25 diff (green remembered / red missed) updating Concept Gaps.
   - **FSRS Spaced Repetition:** Parse `==cloze==` / `Q::A` cards and schedule due reviews into the Academic Planner.
   - **SQ3R Reader** (*Survey → Question → Read → Recite → Review*) and **Feynman Workbench** (4-step plain-language simplification).
4. **Audio Overview:** Spoken study briefing / two-voice dialogue generated from sources via browser Web Speech API.
5. **Interactive Concept Graph & Concept Gaps:** Force-directed canvas graph linking notes, lectures, and syllabus topics, highlighting unaddressed syllabus topics as red Concept Gap nodes.

## Version 3 — Cross-Module Chimera, Leisure & Study Assistant
1. **Unified Leisure & Recovery:** Single `RecoveryItem` model supporting Films/Series (TMDb), Books (Open Library), Podcasts (iTunes/RSS), Sports/Fitness (TheSportsDB + workout log), and Games/Anime (Jikan).
2. **Load-Aware Leisure Auto-Scheduler:** Exam-week cognitive overload automatically defers heavy leisure blocks to weekend recovery slots; pinned live sports matches protect their slot and front-load study earlier; completed focus timers unlock leisure breaks.
3. **Study Assistant & Quick Drawer (`Ctrl+J`):** 4 formal modes (*Socratic Examiner*, *Concept Simplifier*, *Practice Generator*, *Schedule Advisor*) with **Metacognitive Confidence Calibration (`1–5`)** and pre-cached Demo Student responses when no BYOK key is set.
4. **Cross-Module Activity Log & Exports:** Real-time feed of cross-module cascades + 1-click RFC 5545 `.ics` export + 1-click `.zip` Markdown workspace export.

## Version 4 — Testing, Verification & Hardening
1. Vitest unit/integration suite covering all `src/core/` algorithms, parsers, SSRF guards, and fallback paths.
2. Security audit: SSRF blocking, XSS sanitization, prompt injection fencing.
3. Zero-key & offline verification across all non-AI workflows.

## Version 5 — Deployment, Kiro Audit & Submission
1. Production web deployment with `<10s` Demo Student boot.
2. Clean `.kiro/` root directory, `MIT` `LICENSE`, showcase `README.md`, and 3-minute demo video readiness.
