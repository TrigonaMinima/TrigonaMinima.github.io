import { globSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { config } from '../../scripts/config.mjs';

// The widget and analytics are third-party. Tests must not call them.
test.beforeEach(async ({ page }) => {
  await page.route(/goodreads\.com|googletagmanager\.com|google-analytics\.com/, (route) => route.abort());
});

const OOTY = '/2023/12/ooty/';

test('heatmap shows one cell per month with posts', async ({ page }) => {
  await page.goto('/');
  const expected = await page.evaluate(() => new Set(JSON.parse(document.getElementById('heatmap-post-dates').textContent)).size);
  await expect(page.locator('.heatmap rect')).toHaveCount(expected);
});

test('heatmap cells and labels have the right text', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.heatmap .month')).toHaveText(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
  await expect(page.locator('.heatmap rect title').first()).toHaveText(/^\d+ posts?$/);
});

test('heatmap year links to its section', async ({ page }) => {
  await page.goto('/');
  await page.locator('.heatmap a', { hasText: '2016' }).click();
  await expect(page).toHaveURL(/#2016$/);
});

test('theme toggle recolors the heatmap and survives a reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const cell = page.locator('.heatmap rect').first();
  const before = await cell.evaluate((el) => getComputedStyle(el).fill);
  await page.locator('#theme-toggle').click();
  await expect.poll(() => cell.evaluate((el) => getComputedStyle(el).fill)).not.toBe(before);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('clock peaks stop off screen and run on screen', async ({ page }) => {
  await page.goto('/');
  const mutations = () =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          let count = 0;
          const observer = new MutationObserver((list) => (count += list.length));
          observer.observe(document.querySelector('svg.peaks'), { childList: true, attributes: true, subtree: true });
          setTimeout(() => resolve(count), 400);
        }),
    );
  await page.waitForTimeout(300);
  expect(await mutations()).toBe(0);
  await page.locator('svg.peaks').scrollIntoViewIfNeeded();
  await expect.poll(mutations).toBeGreaterThan(0);
});

test('lightbox opens a photo at its real proportions', async ({ page }) => {
  await page.goto(OOTY);
  const links = page.locator('.gallery-popup a, .single-image-popup a');
  const index = await links.evaluateAll((all) => all.findIndex((a) => +a.dataset.pswpHeight > +a.dataset.pswpWidth));
  expect(index).toBeGreaterThanOrEqual(0);
  const link = links.nth(index);
  const ratio = await link.evaluate((a) => a.dataset.pswpWidth / a.dataset.pswpHeight);
  await link.click();
  const image = page.locator('.pswp__item[aria-hidden="false"] img.pswp__img:not(.pswp__img--placeholder)');
  await expect(image).toBeVisible();
  await expect.poll(async () => { const b = await image.boundingBox(); return Math.abs(b.width / b.height - ratio) < 0.02; }).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('.pswp')).toHaveCount(0);
});

for (const path of [OOTY, '/2021/08/flutter_app_3/', '/2022/10/tiktok-monolith-review/', '/2026/07/linear-regression/']) {
  for (const width of [375, 1280]) {
    test(`images keep their proportions on ${path} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(path);
      const bad = await page.locator('article img').evaluateAll((all) =>
        all
          .map((i) => {
            const s = getComputedStyle(i);
            const w = i.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
            const expected = (w * i.getAttribute('height')) / i.getAttribute('width');
            return { src: i.getAttribute('src'), off: Math.abs(i.clientHeight - expected), over: i.clientWidth > innerWidth && !i.closest('.lr-fig-scroll') };
          })
          .filter((r) => r.off > 2 || r.over),
      );
      expect(bad).toEqual([]);
    });
  }
}

test('math renders on a math post', async ({ page }) => {
  await page.goto('/2026/07/linear-regression/');
  await expect(page.locator('.MathJax_CHTML, .MathJax').first()).toBeAttached({ timeout: 20_000 });
});

test('fonts come from this site', async ({ page }) => {
  await page.goto('/');
  expect(await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('16px Alice'); })).toBe(true);
});

test('pages request nothing from unpkg, d3js or Google Fonts', async ({ page }) => {
  const hosts = new Set();
  page.on('request', (r) => hosts.add(new URL(r.url()).host));
  await page.goto('/');
  await page.goto(OOTY);
  await page.locator('.gallery-popup a').first().click();
  await expect(page.locator('.pswp')).toBeVisible();
  expect([...hosts].filter((h) => /unpkg|d3js|fonts\.g/.test(h))).toEqual([]);
});

// An animated width or height moves the text below the image while the page loads.
test('figure images animate only the hover effect', async ({ page }) => {
  await page.goto(OOTY);
  const animated = await page.locator('figure img').first().evaluate((el) => getComputedStyle(el).transitionProperty);
  expect(animated).toBe('transform, opacity');
});

// A linked image once shrank to 20x20 until its file arrived, and then pushed the text down.
for (const width of [412, 1000]) {
  test(`figure images keep their space before they load at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 823 });
    await page.route('**/*', (route) => (route.request().resourceType() === 'image' ? route.abort() : route.fallback()));
    const narrowest = [];
    for (const url of [OOTY, '/2026/07/linear-regression/']) {
      await page.goto(url);
      narrowest.push(await page.locator('figure img').evaluateAll((all) => Math.min(...all.map((i) => i.getBoundingClientRect().width))));
    }
    expect(Math.min(...narrowest)).toBeGreaterThan(200);
  });
}

test('a linked figure image is never enlarged', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 823 });
  await page.goto('/2023/11/bipartite-viz/');
  const enlarged = await page.locator('figure > a > img').evaluateAll((all) => all.filter((i) => i.getBoundingClientRect().width > +i.getAttribute('width')).length);
  expect(enlarged).toBe(0);
});

// Dark links are too close in color to the text around them, so they need an underline.
const QUOTE = `document.getElementById('gr_quote_body').innerHTML = '“A quote.” —<a href="https://www.goodreads.com/">An Author</a>'`;

test('links stand out from the text around them on every page in dark mode', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.route(/goodreads\.com\/quotes/, (route) => route.fulfill({ contentType: 'text/javascript', body: QUOTE }));
  const pages = globSync('**/index.html', { cwd: config.siteDir }).map((file) => `/${file.replace(/index\.html$/, '')}`);
  const bad = [];
  for (const url of pages) {
    await page.goto(url);
    await expect(page.locator('#gr_quote_body a')).toBeAttached();
    await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
    const links = await page.evaluate(async () => {
      document.querySelectorAll('details').forEach((d) => { d.open = true; }); // axe skips hidden links
      const { violations } = await globalThis.axe.run({ runOnly: ['link-in-text-block'] });
      return violations.flatMap((v) => v.nodes.map((n) => n.html.slice(0, 90)));
    });
    bad.push(...links.map((link) => `${url} ${link}`));
  }
  expect(pages.length).toBeGreaterThan(50);
  expect(bad).toEqual([]);
});

test('post titles on the home page have no underline in dark mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  const title = page.locator(`main a[href*="${OOTY}"]`).first();
  expect(await title.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe('none');
});
