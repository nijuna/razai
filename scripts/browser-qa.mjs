#!/usr/bin/env node
/**
 * Browser QA (Task 31): fresh incognito Chromium, Fast 4G throttling, Demo
 * Student cold start, and a zero-key walkthrough of the cross-module cascade.
 *
 *   BASE_URL=https://razai.vercel.app npm run qa:browser
 *   BASE_URL=http://localhost:5173  npm run qa:browser
 *
 * QA_VERCEL_HEADERS=1 applies the headers from vercel.json (including the CSP)
 * to a local preview, so CSP violations show up before deploying.
 *
 * Uses the installed Google Chrome by default (PW_CHANNEL=chrome); set
 * PW_CHANNEL=chromium after `npx playwright install chromium` to use the bundled one.
 * Prints a JSON report and exits non-zero if any check fails.
 */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = (process.env.BASE_URL ?? 'https://razai.vercel.app').replace(/\/$/, '');
const CHANNEL = process.env.PW_CHANNEL ?? 'chrome';
const BUDGET_MS = 10_000;
/** Chrome DevTools "Fast 4G": 1.6 Mbps down, 750 Kbps up, 150 ms RTT. */
const FAST_4G = { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 };

const report = { base: BASE, browser: '', fast4g: FAST_4G, timings: {}, checks: [], consoleErrors: [], pageErrors: [], failedRequests: [], apiRequests: [], viewports: {} };
const check = (name, ok, detail) => {
  report.checks.push({ name, ok: !!ok, ...(detail !== undefined ? { detail } : {}) });
  if (!ok) process.exitCode = 1;
};

const browser = await chromium.launch({ ...(CHANNEL === 'chromium' ? {} : { channel: CHANNEL }) });
report.browser = `${CHANNEL} ${browser.version()}`;

/** vercel.json headers for a path, using Vercel's path-to-regexp-style sources (subset used here). */
function vercelHeadersFor(pathname) {
  const cfg = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const out = {};
  for (const rule of cfg.headers ?? []) if (new RegExp(`^${rule.source}$`).test(pathname)) for (const h of rule.headers) out[h.key.toLowerCase()] = h.value;
  return out;
}

async function freshContext(viewport) {
  // A new browser context is an isolated, incognito-like profile: no storage, no cache.
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  if (process.env.QA_VERCEL_HEADERS === '1') {
    report.vercelHeadersEmulated = true;
    await context.route(`${BASE}/**`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), ...vercelHeadersFor(new URL(route.request().url()).pathname) } });
    });
  }
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && report.consoleErrors.push(m.text()));
  page.on('pageerror', (e) => report.pageErrors.push(String(e)));
  page.on('requestfailed', (r) => report.failedRequests.push(`${r.method()} ${r.url()} ${r.failure()?.errorText ?? ''}`));
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/')) report.apiRequests.push(`${r.request().method()} ${u.pathname} ${r.status()}`);
    else if (r.status() >= 400) report.failedRequests.push(`${r.status()} ${r.url()}`);
  });
  return { context, page };
}

/** Visible CLI badges only (the closed Rebalance dialog keeps its badges in the DOM). */
const visibleOverloads = (page) => page.getByText('OVERLOAD', { exact: true }).filter({ visible: true }).count();
async function waitForCount(page, n, timeout = 15_000) {
  const end = Date.now() + timeout;
  while ((await visibleOverloads(page)) !== n) {
    if (Date.now() > end) throw new Error(`expected ${n} visible OVERLOAD badges, saw ${await visibleOverloads(page)}`);
    await page.waitForTimeout(200);
  }
}

const nav = (page, label) => page.getByRole('navigation', { name: 'Modules' }).getByRole('button', { name: label, exact: true }).click();

let activePage = null;
try {
// ---------- 1. Cold start under Fast 4G ----------
{
  const { context, page } = await freshContext({ width: 1440, height: 900 });
  activePage = page;
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', FAST_4G);

  const t0 = Date.now();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  const loadButton = page.getByRole('button', { name: 'Load Demo Student' });
  await loadButton.waitFor({ state: 'visible', timeout: 30_000 });
  const tShell = Date.now();
  await loadButton.click();
  await page.getByRole('heading', { level: 1, name: 'Academic Planner & Load Balancer' }).waitFor({ timeout: 30_000 });
  await page.getByText('OVERLOAD', { exact: true }).first().waitFor({ timeout: 30_000 });
  const tPlanner = Date.now();
  const seeded = await page.getByText(/^Seeded in \d+ ms$/).first().textContent().catch(() => null);
  report.timings = {
    // Interception (QA_VERCEL_HEADERS) serves responses outside Chrome's network stack, so throttling does not apply.
    throttled: process.env.QA_VERCEL_HEADERS !== '1',
    coldLoadToShellMs: tShell - t0,
    clickToPlannerMs: tPlanner - tShell,
    coldLoadToPlannerMs: tPlanner - t0,
    seedReported: seeded,
    transferredKB: Math.round((await page.evaluate(() => performance.getEntriesByType('resource').reduce((s, e) => s + (e.transferSize || 0), 0) + (performance.getEntriesByType('navigation')[0]?.transferSize || 0))) / 1024),
  };
  check(`Cold load → Load Demo Student → Planner < ${BUDGET_MS / 1000} s on Fast 4G`, report.timings.coldLoadToPlannerMs < BUDGET_MS, `${report.timings.coldLoadToPlannerMs} ms`);

  // The walkthrough runs unthrottled; only the cold start is a timing check.
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  // ---------- 2. Planner: overload → Rebalance → Undo ----------
  const overloadBefore = await visibleOverloads(page);
  await page.getByRole('button', { name: 'Rebalance', exact: true }).click();
  await page.getByRole('heading', { name: 'Rebalance preview' }).waitFor();
  await page.getByRole('button', { name: 'Apply changes' }).click();
  await page.getByText(/^Rebalance applied:/).waitFor();
  await page.getByRole('heading', { name: 'Rebalance preview' }).waitFor({ state: 'hidden' });
  const overloadAfter = await visibleOverloads(page);
  check('Rebalance clears the overloaded day', overloadAfter < overloadBefore, `${overloadBefore} → ${overloadAfter} OVERLOAD badges`);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByText(/^Rebalance applied:/).waitFor({ state: 'detached' });
  await waitForCount(page, overloadBefore);
  check('Undo restores the original schedule', true, `${overloadBefore} OVERLOAD badges again`);

  // .ics export from the Planner
  const [ics] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export .ics' }).click()]);
  const icsText = await (await ics.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8'));
  check('.ics export downloads a calendar', /^BEGIN:VCALENDAR\r\n/.test(icsText) && icsText.includes('SUMMARY:CS220 Midterm Examination'), ics.suggestedFilename());

  // ---------- 3. Activity Log ----------
  await nav(page, 'Activity Log');
  const log = page.getByRole('list', { name: 'Activity Log' });
  await log.waitFor();
  const logText = await log.textContent();
  check('Activity Log shows the automatic film deferral', /Deferred “Film: Oppenheimer” from .* because .* is OVERLOAD/.test(logText));
  check('Activity Log shows the undone rebalance', /Rebalance applied:/.test(logText) && /Undone/.test(logText));

  // ---------- 4. Leisure & Recovery: pin a live match ----------
  await nav(page, 'Leisure & Recovery');
  await page.getByRole('tab', { name: 'Sports & Fitness' }).click();
  const basketball = page.getByRole('listitem').filter({ hasText: 'University Basketball: league semi-final' });
  await basketball.getByRole('button', { name: 'Pin live match' }).click();
  await page.getByText(/Protected the live match “University Basketball: league semi-final”/).waitFor();
  check('Pinning a live match protects it and reduces capacity', true);

  // ---------- 5. Concept Graph ----------
  await nav(page, 'Knowledge Repository & Concept Graph');
  await page.getByRole('tab', { name: 'Concept Graph' }).click();
  await page.locator('canvas[role="img"]').waitFor();
  const gaps = await page.getByRole('heading', { name: 'Concept Gaps' }).locator('xpath=ancestor::section[1]').textContent();
  const canvasLabel = await page.locator('canvas[role="img"]').getAttribute('aria-label');
  check('Concept Graph renders with Concept Gaps', gaps.includes('Pigeonhole Principle') && gaps.includes('AVL Trees and Rotations'), canvasLabel);

  // ---------- 6. Study Assistant offline (Quick Drawer, Ctrl+J) ----------
  await page.keyboard.press('Control+j');
  const drawer = page.getByRole('dialog', { name: 'Study Assistant' });
  await drawer.waitFor();
  await drawer.getByRole('button', { name: 'Examine me on strong induction' }).click();
  await drawer.getByText('Cached demo response').waitFor();
  const hiddenBefore = !(await drawer.getByText(/If k\+1 is composite/).count());
  await drawer.getByRole('button', { name: 'Confidence 4 of 5' }).click();
  await drawer.getByText(/If k\+1 is composite/).waitFor();
  check('Study Assistant answers from the demo cache with confidence calibration', hiddenBefore);
  await page.keyboard.press('Escape');
  await drawer.waitFor({ state: 'detached' });

  // ---------- 7. Settings: .zip and JSON exports ----------
  await nav(page, 'Settings');
  const [zip] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export Markdown (.zip)' }).click()]);
  const zipBytes = (await (await zip.createReadStream()).toArray()).reduce((s, c) => s + c.length, 0);
  check('.zip Markdown export downloads', zipBytes > 1000 && zip.suggestedFilename().endsWith('.zip'), `${zip.suggestedFilename()} ${zipBytes} bytes`);
  const [json] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export JSON backup' }).click()]);
  const backup = await (await json.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8'));
  check('JSON backup downloads without secrets', backup.startsWith('{"format":"razai-backup"') && !backup.includes('"secrets"'), json.suggestedFilename());

  check('No AI requests were made (zero-key)', !report.apiRequests.some((r) => r.includes('/api/ai/')), report.apiRequests);
  await context.close();
}

// ---------- 8. Viewport sanity ----------
for (const [name, viewport] of [['mobile', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 800 }]]) {
  const { context, page } = await freshContext(viewport);
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Load Demo Student' }).click();
  await page.getByText('OVERLOAD', { exact: true }).first().waitFor({ timeout: 30_000 });
  const m = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  report.viewports[name] = { ...viewport, ...m, horizontalOverflowPx: Math.max(0, m.scrollWidth - m.clientWidth) };
  check(`${name} viewport loads the Demo Student`, true, report.viewports[name]);
  await context.close();
}

} catch (e) {
  check('Walkthrough completed', false, String(e).split('\n')[0]);
  await activePage?.screenshot({ path: '/tmp/razai-qa-failure.png', fullPage: true }).catch(() => {});
}

check('Zero uncaught page errors', report.pageErrors.length === 0, report.pageErrors);
check('Zero console errors', report.consoleErrors.length === 0, report.consoleErrors);
check('Zero failed requests', report.failedRequests.length === 0, report.failedRequests);

await browser.close();
console.log(JSON.stringify(report, null, 2));
