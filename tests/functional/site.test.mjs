import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { config } from '../../scripts/config.mjs';
import { select, textContent } from '../../scripts/dom.mjs';
import { localPath } from '../../scripts/markup.mjs';
import { srcsetUrls } from '../helpers/fixtures.mjs';
import { builtPage, pages } from '../helpers/built-site.mjs';

const names = (list) => list.map((p) => p.name);
const accessibleName = (el) =>
  (el.attribs['aria-label'] || textContent(el) || select('img', el)[0]?.attribs.alt || '').trim();
const hasMath = (p) => /\\\(|\\\[/.test(textContent(p.$('#main-content')));
const loadsMathJax = (p) => p.$('script[src*="mathjax" i]').length > 0;

describe('built pages', () => {
  it('should_declare_a_language', () => {
    expect(names(pages.filter((p) => p.$('html')[0]?.attribs.lang !== 'en'))).toEqual([]);
  });

  it('should_have_one_main_landmark', () => {
    expect(names(pages.filter((p) => p.$('main#main-content').length !== 1))).toEqual([]);
  });

  it('should_name_every_header_and_footer_link', () => {
    const bad = pages.flatMap((p) =>
      p.$('.site-header a, .site-footer a').filter((a) => !accessibleName(a)).map((a) => `${p.name} ${a.attribs.href}`),
    );
    expect(bad).toEqual([]);
  });

  it('should_use_the_live_host_in_canonical_links', () => {
    const bad = pages.filter((p) => !p.$('link[rel=canonical]')[0]?.attribs.href?.startsWith('https://shivamrana.me/'));
    expect(names(bad)).toEqual([]);
  });

  it('should_not_load_images_through_the_old_host', () => {
    expect(names(pages.filter((p) => p.$('img[src*="trigonaminima.github.io"]').length))).toEqual([]);
  });

  it('should_load_site_images_from_the_same_build', () => {
    expect(names(pages.filter((p) => p.$('img[src^="https://shivamrana.me"]').length))).toEqual([]);
  });

  it('should_load_mathjax_on_every_math_page_and_nowhere_else', () => {
    expect(names(pages.filter(loadsMathJax))).toEqual(names(pages.filter(hasMath)));
  });

  it('should_have_at_least_one_math_page', () => {
    expect(pages.some(hasMath)).toBe(true);
  });

  it('should_not_load_d3_on_the_home_page', () => {
    expect(builtPage('index.html').$('script[src*="d3"]').length).toBe(0);
  });

  it('should_not_load_photoswipe_or_the_site_fonts_from_other_hosts', () => {
    const bad = pages.filter((p) => p.$('link[href*="unpkg.com"], script[src*="unpkg.com"], link[href*="family=Alice"]').length);
    expect(names(bad)).toEqual([]);
  });

  it('should_preload_the_body_font_from_this_site', () => {
    const hrefs = new Set(pages.map((p) => p.$('link[rel=preload][as=font]')[0]?.attribs.href));
    expect([...hrefs].map((h) => h && existsSync(path.join(config.siteDir, h)))).toEqual([true]);
  });

  it('should_give_every_image_dimensions', () => {
    const bad = pages.flatMap((p) =>
      p.$('img').filter((i) => !(+i.attribs.width > 0 && +i.attribs.height > 0)).map((i) => `${p.name} ${i.attribs.src}`),
    );
    expect(bad).toEqual([]);
  });

  it('should_only_reference_image_files_that_exist', () => {
    const urls = pages.flatMap((p) =>
      p.$('img').flatMap((i) => [i.attribs.src, ...srcsetUrls(i.attribs.srcset)]),
    );
    const missing = urls.map(localPath).filter((file) => file && !existsSync(path.join(config.siteDir, file)));
    expect(missing).toEqual([]);
  });

  it('should_give_lightbox_images_an_alt_attribute', () => {
    expect(names(pages.filter((p) => p.$('.single-image-popup img:not([alt]), .gallery-popup img:not([alt])').length))).toEqual([]);
  });

  it('should_keep_the_quote_and_analytics_scripts', () => {
    const $ = builtPage('index.html').$;
    expect([
      $('header #gr_quote_body').length,
      $('header script[async][src="https://www.goodreads.com/quotes/widget/12149311-shivam?v=2"]').length,
      $('script[async][src^="https://www.googletagmanager.com/gtag/js"]').length,
    ]).toEqual([1, 1, 1]);
  });

  it('should_not_publish_build_tooling', () => {
    const leaked = ['package.json', 'scripts', 'tests', 'Makefile', 'node_modules', 'TASKS.md'];
    expect(leaked.filter((f) => existsSync(path.join(config.siteDir, f)))).toEqual([]);
  });
});
