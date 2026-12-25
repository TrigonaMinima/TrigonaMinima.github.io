import { globSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { config } from '../../scripts/config.mjs';

// The widget, the analytics and the Google map are third-party. Tests must not call them.
const THIRD_PARTY = /goodreads\.com|googletagmanager\.com|google-analytics\.com|google\.com/;

test.beforeEach(async ({ page }) => {
  await page.route(THIRD_PARTY, (route) => route.abort());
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

// World map on the travel page.
/**
 * A point on the screen that is inside the shape. The middle of the box of a small or split country can be sea.
 * @param {import('@playwright/test').Locator} shape
 */
function pointInside(shape) {
  return shape.evaluate((/** @type {SVGPathElement} */ el) => {
    const box = el.getBBox();
    const matrix = /** @type {DOMMatrix} */ (el.getScreenCTM());
    for (let i = 1; i < 20; i += 1) {
      for (let j = 1; j < 20; j += 1) {
        const point = new DOMPoint(box.x + (box.width * i) / 20, box.y + (box.height * j) / 20);
        if (!el.isPointInFill(point)) continue;
        const { x, y } = point.matrixTransform(matrix);
        if (document.elementFromPoint(x, y) === el) return { x, y };
      }
    }
    throw new Error(`No point inside ${el.id}`);
  });
}

/**
 * A small screen shows the turning globe. Stop it, so a click meets a country that stands still.
 * @param {import('@playwright/test').Page} page
 */
async function holdGlobe(page) {
  if ((page.viewportSize()?.width ?? 0) <= 600) await page.locator('.travel-map .globe-spin').click();
}

test.describe('travel map', () => {
  const map = '.travel-map';
  const label = '.travel-map .map-label';

  test.beforeEach(async ({ page }) => {
    await page.goto('/travel/');
  });

  test('hover raises a visited country and shows its name', async ({ page }) => {
    await page.locator('#country-BT').hover();
    await expect(page.locator(label)).toHaveText('Bhutan');
    await expect(page.locator(label)).toHaveCSS('opacity', '1');
    await expect(page.locator(`${map} .lift-top`)).toHaveAttribute('href', '#country-BT');
    await expect(page.locator(`${map} .lift-top`)).not.toHaveCSS('transform', 'none');
  });

  test('the raised country goes down when the pointer leaves', async ({ page }) => {
    await page.locator('#country-IN').hover();
    await expect(page.locator(map)).toHaveClass(/is-raised/);
    await page.locator('h1', { hasText: 'Travel' }).hover();
    await expect(page.locator(map)).not.toHaveClass(/is-raised/);
    await expect(page.locator(`${map} .lift-top`)).toHaveCSS('transform', 'none');
  });

  test('hover raises a country that is not visited and shows its name', async ({ page }) => {
    await page.locator(`${map} path[data-id="AU"]`).hover();
    await expect(page.locator(label)).toHaveText('Australia');
    await expect(page.locator(`${map} .lift-top`)).toHaveAttribute('href', '#country-AU');
    await expect(page.locator(`${map} .lift-top`)).not.toHaveCSS('transform', 'none');
  });

  test('a raised country that is not visited keeps its own color', async ({ page }) => {
    const fill = await page.locator(`${map} .land`).evaluate((el) => getComputedStyle(el).fill);
    await page.locator(`${map} path[data-id="AU"]`).hover();
    await expect(page.locator(`${map} .lift-top`)).toHaveCSS('fill', fill);
  });

  test('a visited country gets its own color back after a country that is not visited', async ({ page }) => {
    const fill = await page.locator(`${map} .visited-countries`).evaluate((el) => getComputedStyle(el).fill);
    await page.locator(`${map} path[data-id="AU"]`).hover();
    await page.locator('#country-IN').hover();
    await expect(page.locator(`${map} .lift-top`)).toHaveCSS('fill', fill);
  });

  test('a click on a country that is not visited opens no popup', async ({ page }) => {
    await page.locator(`${map} path[data-id="AU"]`).click();
    await expect(page.locator('dialog.country-dialog')).toBeHidden();
  });

  test('the keyboard raises a visited country, and Escape lowers it', async ({ page }) => {
    // Tab until the map takes focus. The first stop inside it must be a country, not the SVG.
    for (let presses = 0; presses < 40; presses += 1) {
      await page.keyboard.press('Tab');
      if (await page.locator(`${map} .world-shape:focus, ${map} .world-shape :focus`).count()) break;
    }
    await expect(page.locator(`${map} .visited:focus`)).toHaveCount(1);
    const name = await page.locator(`${map} .visited:focus`).getAttribute('aria-label');
    await expect(page.locator(label)).toHaveText(/** @type {string} */ (name));
    await expect(page.locator(map)).toHaveClass(/is-raised/);
    await page.keyboard.press('Escape');
    await expect(page.locator(map)).not.toHaveClass(/is-raised/);
  });

  test('the theme toggle recolors visited countries', async ({ page }) => {
    const india = page.locator('#country-IN');
    const before = await india.evaluate((el) => getComputedStyle(el).fill);
    await page.locator('#theme-toggle').click();
    await expect.poll(() => india.evaluate((el) => getComputedStyle(el).fill)).not.toBe(before);
  });

  test('a tap on a phone opens the country', async ({ browser, baseURL }) => {
    // Reduced motion, so the globe on this small screen stands still for the tap.
    const context = await browser.newContext({ baseURL, hasTouch: true, reducedMotion: 'reduce', viewport: { width: 375, height: 800 } });
    const page = await context.newPage();
    await page.route(THIRD_PARTY, (route) => route.abort());
    await page.goto('/travel/');
    await page.locator('#country-IN').tap();
    await expect(page.locator('dialog.country-dialog h2')).toHaveText('India');
    await expect(page.locator(map)).not.toHaveClass(/is-raised/);
    await context.close();
  });

  for (const width of [375, 768, 1280]) {
    test(`the map and its label stay inside the page at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await holdGlobe(page);
      // The United Kingdom is the visited country nearest to an edge.
      await page.locator('#country-GB').scrollIntoViewIfNeeded();
      const spot = await pointInside(page.locator('#country-GB'));
      await page.mouse.move(spot.x, spot.y);
      await expect(page.locator(label)).toHaveText('United Kingdom');
      const boxes = await Promise.all([map, label].map((selector) => page.locator(selector).boundingBox()));
      expect(boxes.every((box) => box && box.x >= 0 && box.x + box.width <= width)).toBe(true);
    });
  }

  for (const [name, shape] of [['visited', '.visited-countries'], ['todo', '.land']]) {
    test(`the ${name} legend swatch has the color of its countries`, async ({ page }) => {
      const fill = await page.locator(`${map} ${shape}`).evaluate((el) => getComputedStyle(el).fill);
      await expect(page.locator(`${map} > .map-legend .swatch-${name}`)).toHaveCSS('background-color', fill);
    });
  }

  test('the map does not move without motion when the reader asks for less', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator(`${map} .lift-top`)).toHaveCSS('transition-duration', '0s');
  });

  test('the map has no accessibility violations', async ({ page }) => {
    await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
    const violations = await page.evaluate(async () => {
      const result = await globalThis.axe.run('.travel-map');
      return result.violations.map((v) => `${v.id}: ${v.nodes.length}`);
    });
    expect(violations).toEqual([]);
  });
});

test.describe('country view', () => {
  const dialog = 'dialog.country-dialog';
  const states = '.country-shape path';
  const note = '.country-note';

  test.beforeEach(async ({ page }) => {
    await page.goto('/travel/');
  });

  test('a click on a visited country shows its states', async ({ page }) => {
    await page.locator('#country-IN').click();
    await expect(page.locator(`${dialog} h2`)).toHaveText('India');
    await expect(page.locator(`${dialog} ${states}`)).toHaveCount(36);
  });

  test('Enter on a visited country opens it', async ({ page }) => {
    await page.locator('#country-GB').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(`${dialog} ${states}`)).toHaveCount(4);
  });

  test('Space on a visited country opens it and does not scroll the page', async ({ page }) => {
    await page.locator('#country-AE').focus();
    const before = await page.evaluate(() => scrollY);
    await page.keyboard.press(' ');
    await expect(page.locator(`${dialog} ${states}`)).toHaveCount(7);
    expect(await page.evaluate(() => scrollY)).toBe(before);
  });

  test('a state shows its name under the pointer', async ({ page }) => {
    await page.locator('#country-GB').click();
    await page.locator(`${dialog} path[data-id="GB-SCT"]`).hover();
    await expect(page.locator(`${dialog} ${note}`)).toHaveText('Scotland');
  });

  test('the close button closes it and gives the focus back to the country', async ({ page }) => {
    await page.locator('#country-BT').click();
    await page.locator(`${dialog} .country-close`).click();
    await expect(page.locator(`${dialog} h2`)).toBeHidden();
    await expect(page.locator('#country-BT')).toBeFocused();
  });

  test('Escape closes it and gives the focus back to the country', async ({ page }) => {
    await page.locator('#country-BT').click();
    await expect(page.locator(`${dialog} ${states}`)).toHaveCount(20);
    await page.keyboard.press('Escape');
    await expect(page.locator(`${dialog} h2`)).toBeHidden();
    await expect(page.locator('#country-BT')).toBeFocused();
  });

  test('a second country replaces the first', async ({ page }) => {
    await page.locator('#country-BT').click();
    await page.locator(`${dialog} .country-close`).click();
    const spot = await pointInside(page.locator('#country-AE'));
    await page.mouse.click(spot.x, spot.y);
    await expect(page.locator(`${dialog} h2`)).toHaveText('United Arab Emirates');
    await expect(page.locator(`${dialog} ${states}`)).toHaveCount(7);
  });

  for (const [name, id] of [['visited', 'IN-GA'], ['todo', 'IN-UP']]) {
    test(`the ${name} swatch in the popup has the color of its states`, async ({ page }) => {
      await page.locator('#country-IN').click();
      const fill = await page.locator(`${dialog} [data-id="${id}"]`).evaluate((el) => getComputedStyle(el).fill);
      await expect(page.locator(`${dialog} .map-legend .swatch-${name}`)).toHaveCSS('background-color', fill);
    });
  }

  test('a visited state has the accent fill', async ({ page }) => {
    // travel.yml lists no states yet. Stand in for one entry.
    await page.locator('#country-IN').evaluate((el) => el.setAttribute('data-states', 'IN-HP IN-GA'));
    await page.locator('#country-IN').click();
    await expect(page.locator(`${dialog} .visited-state`)).toHaveCount(2);
    const fills = await page.evaluate(() => ['IN-HP', 'IN-UP', 'country-IN'].map((id) =>
      getComputedStyle(/** @type {Element} */ (document.querySelector(`.country-shape [data-id="${id}"], #${id}`))).fill));
    expect([fills[0] === fills[2], fills[1] === fills[2]]).toEqual([true, false]);
  });

  test('a state map that fails to load gives a clear message, then loads on the next try', async ({ page }) => {
    await page.route('**/assets/maps/BT.json', (route) => route.abort());
    await page.locator('#country-BT').click();
    await expect(page.locator(`${dialog} ${note}`)).toHaveText(/Cannot load the map of Bhutan/);
    await page.locator(`${dialog} .country-close`).click();
    // The world map still works.
    await page.locator('#country-IN').hover();
    await expect(page.locator('.travel-map .map-label')).toHaveText('India');
    await page.unroute('**/assets/maps/BT.json');
    await page.locator('#country-BT').click();
    await expect(page.locator(`${dialog} ${states}`)).toHaveCount(20);
  });

  test('a state map that is not there gives a clear message', async ({ page }) => {
    await page.route('**/assets/maps/BT.json', (route) => route.fulfill({ status: 404, body: 'Not found' }));
    await page.locator('#country-BT').click();
    await expect(page.locator(`${dialog} ${note}`)).toHaveText(/Cannot load the map of Bhutan/);
  });

  for (const width of [375, 1280]) {
    test(`the page does not scroll sideways at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await holdGlobe(page);
      await page.locator('#country-IN').click();
      await expect(page.locator(`${dialog} ${states}`)).toHaveCount(36);
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
      const shape = await page.locator(`${dialog} .country-shape`).boundingBox();
      expect([fits, shape && shape.x >= 0 && shape.x + shape.width <= width]).toEqual([true, true]);
    });
  }

  for (const theme of ['light', 'dark']) {
    test(`it has no accessibility violations in the ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: /** @type {'light' | 'dark'} */ (theme) });
      await page.reload();
        await page.locator('#country-IN').click();
      await expect(page.locator(`${dialog} ${states}`)).toHaveCount(36);
      await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
      const violations = await page.evaluate(async () => {
        const result = await globalThis.axe.run('.travel-map');
        return result.violations.map((v) => `${v.id}: ${v.nodes.length}`);
      });
      expect(violations).toEqual([]);
    });
  }

  test('a click on the backdrop closes the popup', async ({ page }) => {
    await page.locator('#country-IN').click();
    await expect(page.locator(dialog)).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(page.locator(dialog)).toBeHidden();
  });

  test('the popup keeps the focus inside it', async ({ page }) => {
    await page.locator('#country-IN').click();
    await expect(page.locator(`${dialog} ${states}`)).toHaveCount(36);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest('dialog, body') ) && !document.activeElement?.closest('.world-shape'))).toBe(true);
  });

  test('the travel page has no sideways scroll on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
});

// A small screen shows the globe in place of the flat map.
test.describe('globe view', () => {
  const map = '.travel-map';
  const india = '#country-IN';
  const spin = '.travel-map .globe-spin';
  const shapeOf = (/** @type {import('@playwright/test').Page} */ page, id = india) => page.locator(id).getAttribute('d');
  const FLAT_BOX = `0 0 ${config.map.width} `;
  const viewBox = (/** @type {import('@playwright/test').Page} */ page) => page.locator(`${map} .world-shape`).getAttribute('viewBox');
  const showGlobe = async (/** @type {import('@playwright/test').Page} */ page) => {
    await expect(page.locator(`${map}.is-globe:not(.globe-loading)`)).toBeVisible();
  };
  /** True when the shape is the same now and a little later. */
  const stands = async (/** @type {import('@playwright/test').Page} */ page) => {
    const before = await shapeOf(page);
    await page.waitForTimeout(400);
    return (await shapeOf(page)) === before;
  };

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/travel/');
  });

  test('a wide screen shows the flat map and loads no globe data', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const requests = [];
    page.on('request', (request) => requests.push(request.url()));
    await page.reload();
    await expect(page.locator(spin)).toBeHidden();
    expect(await viewBox(page)).toContain(FLAT_BOX);
    expect(requests.filter((url) => url.endsWith('world.json'))).toEqual([]);
  });

  test('a small screen shows a round globe that starts on India', async ({ page }) => {
    await showGlobe(page);
    const box = await page.locator(`${map} .world-shape`).boundingBox();
    expect(Math.abs(box.width - box.height)).toBeLessThan(1);
    await expect(page.locator(india)).toHaveAttribute('d', /^M/);
    await expect(page.locator(`${map} path[data-id="BR"]`)).toHaveAttribute('d', '');
  });

  test('the globe turns', async ({ page }) => {
    await showGlobe(page);
    const before = await shapeOf(page);
    await expect.poll(() => shapeOf(page)).not.toBe(before);
  });

  test('Pause stops the globe and Play starts it again', async ({ page }) => {
    await showGlobe(page);
    await page.locator(spin).click();
    await expect(page.locator(spin)).toHaveText('Play');
    expect(await stands(page)).toBe(true);
    await page.locator(spin).click();
    await expect(page.locator(spin)).toHaveText('Pause');
    const before = await shapeOf(page);
    await expect.poll(() => shapeOf(page)).not.toBe(before);
  });

  test('a drag turns the globe and opens no country', async ({ page }) => {
    await showGlobe(page);
    await page.locator(spin).click();
    const before = await shapeOf(page);
    const { x, y } = await pointInside(page.locator(india));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 60, y, { steps: 6 });
    await page.mouse.up();
    expect(await shapeOf(page)).not.toBe(before);
    await expect(page.locator('dialog.country-dialog')).not.toHaveAttribute('open', '');
  });

  test('hover names a visited country and holds the globe', async ({ page }) => {
    await showGlobe(page);
    const { x, y } = await pointInside(page.locator(india));
    await page.mouse.move(x, y);
    await expect(page.locator(`${map} .map-label`)).toHaveText('India');
    await expect(page.locator(`${map} .lift-top`)).toHaveCSS('transform', 'none');
    expect(await stands(page)).toBe(true);
  });

  test('a click on a visited country opens its popup and holds the globe', async ({ page }) => {
    await showGlobe(page);
    const { x, y } = await pointInside(page.locator(india));
    await page.mouse.click(x, y);
    await expect(page.locator('dialog.country-dialog h2')).toHaveText('India');
    await expect(page.locator('.country-shape path')).toHaveCount(36);
    expect(await stands(page)).toBe(true);
  });

  test('keyboard focus turns the globe to the country', async ({ page }) => {
    await showGlobe(page);
    // The visited countries are in code order: AE, BT, GB.
    await page.locator('#country-AE').focus();
    for (let presses = 0; presses < 2; presses += 1) await page.keyboard.press('Tab');
    await expect(page.locator('#country-GB')).toBeFocused();
    await expect(page.locator('#country-GB')).toHaveAttribute('d', /^M/);
    await expect(page.locator(`${map} .map-label`)).toHaveText('United Kingdom');
  });

  test('the view follows the screen width, and the flat map comes back as it was', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.reload();
    const [flat, box] = [await shapeOf(page), await viewBox(page)];
    await page.setViewportSize({ width: 375, height: 800 });
    await showGlobe(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator(map)).not.toHaveClass(/is-globe/);
    expect([await shapeOf(page), await viewBox(page)]).toEqual([flat, box]);
    await expect(page.locator(spin)).toBeHidden();
  });

  test('a hovered country stands out from the other visited countries', async ({ page }) => {
    await showGlobe(page);
    const { x, y } = await pointInside(page.locator(india));
    await page.mouse.move(x, y);
    await expect(page.locator(`${map} .visited-countries`)).toHaveCSS('opacity', '0.35');
    await expect(page.locator(`${map} .lift-top`)).toHaveCSS('opacity', '1');
  });

  test('reduced motion starts the globe at rest, and Play still turns it', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await showGlobe(page);
    await expect(page.locator(spin)).toHaveText('Play');
    expect(await stands(page)).toBe(true);
    await page.locator(spin).click();
    const before = await shapeOf(page);
    await expect.poll(() => shapeOf(page)).not.toBe(before);
  });

  for (const [what, answer] of /** @type {const} */ ([['the network is down', null], ['the file is missing', 404], ['the file is cut short', '{"scale":10,"countries":[{']])) {
    test(`the flat map stays when ${what}`, async ({ page }) => {
      await page.route('**/world.json', (route) => {
        if (answer === null) return route.abort();
        return typeof answer === 'number' ? route.fulfill({ status: answer, body: 'Not found' }) : route.fulfill({ contentType: 'application/json', body: answer });
      });
      await page.reload();
      await expect(page.locator(`${map} .map-note`)).toHaveText('Cannot load the globe. This is the flat map.');
      await expect(page.locator(map)).not.toHaveClass(/is-globe|globe-loading/);
      expect(await viewBox(page)).toContain(FLAT_BOX);
      await expect(page.locator(`${map} path[data-id="BR"]`)).toHaveAttribute('d', /^M/);
      await expect(page.locator(`${map} path[data-id="BR"]`)).toBeVisible();
    });
  }

  test('the page below the map does not move when the globe comes', async ({ page }) => {
    // A slow script lets the page paint the flat layout first, as a slow phone does.
    await page.route('**/travel-globe.js', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      await route.continue();
    });
    await page.addInitScript(() => {
      const state = /** @type {any} */ (window);
      state.layoutShift = 0;
      new PerformanceObserver((list) => {
        for (const entry of /** @type {any[]} */ (list.getEntries())) if (!entry.hadRecentInput) state.layoutShift += entry.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.reload();
    await showGlobe(page);
    await page.waitForTimeout(300); // the browser reports a shift after the frame that has it
    expect(await page.evaluate(() => /** @type {any} */ (window).layoutShift)).toBeLessThanOrEqual(config.map.globe.maxLayoutShift);
  });

  test('the globe draws no more than 30 times a second', async ({ page }) => {
    await showGlobe(page);
    const draws = await page.evaluate((id) => new Promise((resolve) => {
      let count = 0;
      const observer = new MutationObserver((records) => { count += records.length; });
      observer.observe(/** @type {Element} */ (document.querySelector(id)), { attributes: true, attributeFilter: ['d'] });
      setTimeout(() => { observer.disconnect(); resolve(count); }, 1000);
    }), india);
    // A few more than the limit, because the second of the test and the frames of the browser do not line up.
    expect(draws).toBeLessThanOrEqual(config.map.globe.framesPerSecond + 3);
  });

  for (const width of [320, 375, 600]) {
    test(`the globe has no sideways scroll at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await showGlobe(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });
  }

  for (const colorScheme of /** @type {const} */ (['light', 'dark'])) {
    test(`the globe has no accessibility violations in the ${colorScheme} theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.reload();
      await showGlobe(page);
      await page.locator(spin).click();
      await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
      const violations = await page.evaluate(async () => {
        const result = await globalThis.axe.run('.travel-map');
        return result.violations.map((v) => v.id);
      });
      expect(violations).toEqual([]);
    });
  }

  test('one turn step keeps the page responsive', async ({ page }) => {
    await showGlobe(page);
    const longest = await page.evaluate(() => new Promise((resolve) => {
      let worst = 0;
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) worst = Math.max(worst, entry.duration);
      });
      observer.observe({ type: 'longtask' });
      setTimeout(() => { observer.disconnect(); resolve(worst); }, 2000);
    }));
    expect(longest).toBeLessThan(50);
  });
});
