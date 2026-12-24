// Run mobile Lighthouse on the budget pages, and compare the medians with the budgets.
// Usage: node scripts/lighthouse.mjs [baseUrl]. Without a URL, it serves the built site.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { chromium } from '@playwright/test';
import lighthouse from 'lighthouse';
import { config } from './config.mjs';

/** @param {number[]} values */
const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

let base = process.argv[2];
/** @type {import('node:child_process').ChildProcessByStdio<null, import('node:stream').Readable, null> | undefined} */
let server;
if (!base) {
  server = spawn(process.execPath, ['scripts/serve.mjs'], { stdio: ['ignore', 'pipe', 'inherit'] });
  // The server prints its URL when it is ready.
  const [url] = await once(server.stdout, 'data');
  base = new URL(String(url).trim()).origin;
}
// Chrome needs its debug port up front.
const probe = createServer().listen(0);
await once(probe, 'listening');
const { port: debugPort } = /** @type {import('node:net').AddressInfo} */ (probe.address());
probe.close();
const browser = await chromium.launch({ args: [`--remote-debugging-port=${debugPort}`] });

let failed = false;
try {
  for (const [page, budget] of Object.entries(config.lighthouse.pages)) {
    /** @type {Record<string, number[]>} */
    const seen = { performance: [], accessibility: [], fcp: [], lcp: [], tbt: [], cls: [] };
    let notes = new Set();
    for (let run = 0; run < config.lighthouse.runs; run++) {
      const result = await lighthouse(base + page, { port: debugPort, onlyCategories: ['performance', 'accessibility'] });
      if (!result || result.lhr.runtimeError) throw new Error(`${page}: ${result?.lhr.runtimeError?.message}`);
      const { categories, audits } = result.lhr;
      seen.performance.push(categories.performance.score ?? 0);
      seen.accessibility.push(categories.accessibility.score ?? 0);
      seen.fcp.push(audits['first-contentful-paint'].numericValue ?? 0);
      seen.lcp.push(audits['largest-contentful-paint'].numericValue ?? 0);
      seen.tbt.push(audits['total-blocking-time'].numericValue ?? 0);
      seen.cls.push(audits['cumulative-layout-shift'].numericValue ?? 0);
      for (const { id } of categories.accessibility.auditRefs) if (audits[id].score === 0) notes.add(id);
    }
    const m = Object.fromEntries(Object.entries(seen).map(([key, values]) => [key, median(values)]));
    const misses = [
      m.performance < budget.performance && 'performance',
      m.accessibility < budget.accessibility && `accessibility (${[...notes].join(', ')})`,
      'cls' in budget && m.cls > budget.cls && 'cls',
    ].filter(Boolean);
    failed ||= misses.length > 0;
    console.log(
      `${page}  perf ${Math.round(m.performance * 100)}  a11y ${Math.round(m.accessibility * 100)}` +
        `  FCP ${(m.fcp / 1000).toFixed(1)}s  LCP ${(m.lcp / 1000).toFixed(1)}s  TBT ${Math.round(m.tbt)}ms  CLS ${m.cls.toFixed(3)}` +
        `  ${misses.length ? `OVER BUDGET: ${misses.join(', ')}` : 'ok'}`,
    );
  }
} finally {
  await browser.close();
  server?.kill();
}
process.exitCode = failed ? 1 : 0;
