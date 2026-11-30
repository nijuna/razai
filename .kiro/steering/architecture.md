---
inclusion: always
---

# Razai — Technical Architecture & Quality Steering

## 1. Tech Stack
- **Frontend:** Vite + React 19 + TypeScript (strict) + Tailwind CSS v4 + Lucide Icons + `react-markdown` + `remark-gfm` + `remark-math` + `rehype-katex`.
- **Client Persistence:** Local-first in-browser **`IndexedDB`** (with `localStorage` used only for lightweight UI state like active tab). Zero login wall, zero mandatory cloud database.
- **Thin Stateless Backend (`server/`):** Modular Express + TypeScript routes (`server/routes/intake.ts`, `server/routes/media.ts`, `server/routes/ai.ts`) used strictly for CORS-restricted fetching/parsing (YouTube transcripts, Readability web scraping, `pdf-parse` v2, optional BYOK proxy). Never persist user data on the server.
- **Testing:** Vitest (`vitest run`) for all pure math, parsers, scheduling algorithms, and security guards.

## 2. Security & Reliability Invariants
- **SSRF Protection:** Any server endpoint accepting a URL MUST reject private/loopback/link-local IPs (`127.0.0.1`, `localhost`, `10.x`, `169.254.x`, `172.16-31.x`, `192.168.x`, `::1`).
- **No Silent Fake Successes:** If PDF parsing, YouTube transcript extraction, or URL scraping fails, return an explicit structured error—never analyze a bare filename or URL string as fake content.
- **Prompt Injection Fencing:** Wrap untrusted scraped/ingested text in explicit data delimiters before passing to any LLM, and require explicit user confirmation before any AI-proposed schedule or note mutation.
- **BYOK Only (No Key Pooling):** Support at most 1 user-provided key per AI provider, stored locally in browser storage—never bundle developer keys or rotate multiple free keys.

## 3. Verification Gate
- Run `npm run lint` (`tsc --noEmit`) and `npm test` (`vitest run`) after implementing each version milestone.
- Build modularly: keep `src/core/` pure and framework-free (grade math, CII, EDF rebalancer, FSRS, Blurting diff, BM25, iCal) so every algorithm is unit-tested.

## 4. Git & Commit Policy
- **Remote:** `https://github.com/nijuna/razai.git`
- **Author Only:** All commits must be authored solely by `nijuna`. **Never** add Claude, Kiro, or any AI as a collaborator or `Co-authored-by:` trailer in commit messages.
- **Commit Style:** Use formal, concise, direct engineering commit messages (e.g., `feat(core): add grade projection solver and tests`). Avoid emojis, filler, or generic AI phrasing.
