import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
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

describe('travel page', () => {
  const travel = builtPage('travel/index.html');
  const visited = () => travel.$('.travel-map path.visited');
  const { visited: wanted, states } = parse(readFileSync(config.map.travelPath, 'utf8'));
  const worldMap = JSON.parse(readFileSync(config.map.outPath, 'utf8'));

  it('should_read_the_visited_list', () => {
    expect(wanted).toContain('IN');
  });

  it('should_show_one_world_map', () => {
    expect(travel.$('.travel-map svg.world-shape')).toHaveLength(1);
  });

  // A code that the map does not have would otherwise vanish without a word.
  it('should_fill_every_visited_country', () => {
    expect(visited().map((p) => p.attribs.id).sort()).toEqual(wanted.map((code) => `country-${code}`).sort());
  });

  it('should_name_every_visited_country', () => {
    const names = wanted.map((code) => worldMap.countries.find((c) => c.id === code)?.name);
    expect(visited().map((p) => p.attribs['aria-label']).sort()).toEqual(names.sort());
  });

  it('should_let_the_keyboard_reach_every_visited_country', () => {
    expect(visited().filter((p) => p.attribs.tabindex !== '0')).toEqual([]);
  });

  it('should_keep_other_countries_out_of_the_tab_order', () => {
    expect(travel.$('.travel-map path:not(.visited)[tabindex]')).toEqual([]);
  });

  it('should_drop_the_google_world_map', () => {
    expect(travel.$('iframe[src*="1yWIZRrUPpPzGsIVb9ynq4EwdVlErjtoC"]')).toEqual([]);
  });

  it('should_have_no_embedded_google_map', () => {
    expect(travel.$('iframe')).toEqual([]);
  });

  it('should_have_no_india_section', () => {
    expect(travel.$('h1, h2').map((h) => textContent(h).trim())).not.toContain('India');
  });

  it('should_make_every_visited_country_a_button', () => {
    expect(visited().filter((p) => p.attribs.role !== 'button')).toEqual([]);
  });

  it('should_ship_a_state_map_for_every_visited_country', () => {
    const missing = wanted.filter((code) => !existsSync(path.join(config.siteDir, config.map.states.outDir, `${code}.json`)));
    expect(missing).toEqual([]);
  });

  it('should_tell_the_page_where_the_state_maps_are', () => {
    expect(travel.$('.travel-map')[0].attribs['data-maps']).toBe(`/${config.map.states.outDir}/`);
  });

  it('should_pass_the_visited_states_of_each_country_to_the_page', () => {
    const passed = Object.fromEntries(visited().map((p) => [p.attribs.id.slice(-2), (p.attribs['data-states'] ?? '').split(' ').filter(Boolean)]));
    expect(passed).toEqual(Object.fromEntries(wanted.map((code) => [code, states?.[code] ?? []])));
  });

  it('should_have_travel_as_its_only_heading', () => {
    expect(travel.$('h1, h2').filter((h) => h.attribs.id !== 'country-title').map((h) => textContent(h).trim())).toEqual(['Travel']);
  });

  it('should_use_the_short_name_in_the_menu_too', () => {
    expect(textContent(travel.$('html')[0])).not.toContain('Travelogue');
  });

  it('should_have_no_intro_text', () => {
    expect(textContent(travel.$('body')[0])).not.toContain('wishlist');
  });

  it('should_put_the_globe_button_after_the_map', () => {
    expect(travel.$('.travel-map svg.world-shape + button.globe-spin')).toHaveLength(1);
  });

  it('should_name_every_country_that_is_not_visited', () => {
    expect(travel.$('.travel-map .land path').filter((p) => !p.attribs['data-name'] || p.attribs.id !== `country-${p.attribs['data-id']}`)).toEqual([]);
  });

  it('should_have_a_legend_for_the_two_fills', () => {
    expect(travel.$('.travel-map > .map-legend li').map((li) => textContent(li).trim())).toEqual(['Visited', 'Not yet visited']);
  });

  it('should_have_the_same_legend_in_the_country_popup', () => {
    expect(travel.$('.country-dialog .map-legend li').map((li) => textContent(li).trim())).toEqual(['Visited', 'Not yet visited']);
  });

  it('should_have_no_view_switch', () => {
    expect(travel.$('.travel-map input')).toEqual([]);
  });

  it('should_hide_the_globe_button_until_the_globe_shows', () => {
    expect('hidden' in travel.$('.travel-map button.globe-spin')[0].attribs).toBe(true);
  });

  // The flat map is most of the page. A phone downloads it and then shows the globe.
  it('should_keep_the_page_inside_its_size_budget', () => {
    expect(readFileSync(path.join(config.siteDir, 'travel/index.html')).length).toBeLessThanOrEqual(config.map.pageMaxBytes);
  });

  it('should_ship_the_globe_data', () => {
    expect(existsSync(path.join(config.siteDir, config.map.globe.outPath))).toBe(true);
  });

  it('should_load_the_globe_script', () => {
    expect(travel.$(`script[src="/${config.map.globe.script}"][defer]`)).toHaveLength(1);
  });

  it('should_have_a_button_that_stops_the_globe', () => {
    expect(textContent(travel.$('.travel-map button.globe-spin')[0]).trim()).toBe('Pause');
  });

  it('should_have_a_place_for_a_globe_error', () => {
    expect(travel.$('.travel-map .map-note[role=status]')).toHaveLength(1);
  });

  it('should_have_one_popup_for_the_country_view', () => {
    expect(travel.$('dialog.country-dialog')).toHaveLength(1);
  });

  it('should_give_the_close_button_a_name', () => {
    expect(accessibleName(travel.$('.country-view button.country-close')[0])).toBe('Close');
  });
});
