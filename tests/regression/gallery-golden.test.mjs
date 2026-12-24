import { expect, it } from 'vitest';
import { rewritePage } from '../../scripts/markup.mjs';
import { page } from '../helpers/fixtures.mjs';

const info = (name, width, height) => [
  `/assets/${name}.jpg`,
  {
    url: `/assets/${name}.jpg`,
    width,
    height,
    variants: [480, 800, 1600].map((w) => ({ url: `/assets/${name}-${w}.webp`, width: w })),
    full: { url: `/assets/${name}-2000.webp`, width: 2000, height: Math.round((2000 * height) / width) },
  },
];

it('should_match_the_golden_gallery', async () => {
  const links = ['wide', 'tall', 'square']
    .map((n) => `  <a href="/assets/${n}.jpg" title="${n}" aria-label="${n}">\n    <img src="/assets/${n}.jpg" alt="" loading="lazy" decoding="async">\n  </a>`)
    .join('\n');
  const html = page(`\n<figure class="third gallery-popup">\n${links}\n  <figcaption>Three &amp; done</figcaption>\n</figure>\n`);
  const out = rewritePage(html, new Map([info('wide', 4032, 3024), info('tall', 3024, 4032), info('square', 3000, 3000)]));
  await expect(out).toMatchFileSnapshot('gallery.golden.html');
});
