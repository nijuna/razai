---
inclusion: manual
---
# Razai — Browser QA Checklist

Run before a release, against either target:
- Local: `npm run build`, `node dist-server/server/index.js`, and `npx vite preview` on port 4180, or `npm run dev` on `http://localhost:5173`.
- Production: `https://razai.vercel.app`.

## Automated pass
- `BASE_URL=https://razai.vercel.app npm run qa:browser` (`scripts/browser-qa.mjs`) prints a JSON report and exits non-zero on any failed check.
  - Add `QA_VERCEL_HEADERS=1` for a local URL to apply the `vercel.json` headers (CSP). That route interception bypasses throttling, so measure timings without it.
- With the Playwright MCP server (`.kiro/settings/mcp.json`), run the same steps interactively in an isolated browser.

## Checklist
1. **Cold start:** fresh isolated context (incognito), cache disabled, Chrome Fast 4G (1.6 Mbps down, 750 Kbps up, 150 ms RTT). Time cold load → **Load Demo Student** → Academic Planner & Load Balancer rendered with an `OVERLOAD` badge. Budget: **< 10 s**.
2. **Cross-module cascade, zero keys:**
   1. Planner: the overloaded Thursday → **Rebalance** → preview → **Apply** → no OVERLOAD → **Undo** → OVERLOAD again.
   2. **Export .ics** downloads a valid calendar.
   3. Activity Log: the automatic "Deferred “Film: Oppenheimer” … because … is OVERLOAD" entry, and the undone rebalance.
   4. Leisure & Recovery → Sports & Fitness → **Pin live match** on the basketball fixture shows "Protected the live match".
   5. Knowledge Repository & Concept Graph → Concept Graph: canvas plus Concept Gaps (Pigeonhole Principle, AVL Trees and Rotations).
   6. `Ctrl+J` → Study Assistant → a cached prompt: "Cached demo response", with the answer hidden until a 1–5 rating.
   7. Settings → Export Markdown (.zip) and Export JSON backup download, with no `secrets`.
3. **Console and network:** zero uncaught errors, zero console errors (including CSP violations), zero failed requests, and no `/api/ai/*` request without a key.
4. **Viewports:** 390 × 844 (mobile) and 1280 × 800 (desktop). The Demo Student loads, and there is no horizontal page overflow (navigation becomes an icon rail below 768 px).
5. **Headers:** `curl -I` on `/` shows the CSP from `vercel.json`, `nosniff`, `strict-origin-when-cross-origin`, and `Permissions-Policy`. On `/api/health` it shows helmet's `default-src 'none'` CSP.
6. **Live API:**
   - `/api/health` returns `{"ok":true}`.
   - `/api/media/search?provider=thesportsdb&q=Liverpool` returns 200 (TheSportsDB key `123`).
   - `POST /api/intake/web` with `http://169.254.169.254/` returns `URL_BLOCKED`.

Record measured timings in `design.md` §15.
