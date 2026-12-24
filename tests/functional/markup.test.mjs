import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { collectImages, localPath, rewritePage, sizesFor, targetWidths } from '../../scripts/markup.mjs';
import { config } from '../../scripts/config.mjs';
import { parsePage, select } from '../../scripts/dom.mjs';
import { page } from '../helpers/fixtures.mjs';

const photo = {
  url: '/assets/a.jpg',
  width: 1200,
  height: 600,
  variants: [
    { url: '/assets/a-480.webp', width: 480 },
    { url: '/assets/a-800.webp', width: 800 },
    { url: '/assets/a-1200.webp', width: 1200 },
  ],
  full: { url: '/assets/a-1200.webp', width: 1200, height: 600 },
};
const infos = new Map([
  ['/assets/a.jpg', photo],
  ['/assets/b.svg', { url: '/assets/b.svg', width: 300, height: 150, variants: [], full: { url: '/assets/b.svg', width: 300, height: 150 } }],
]);
const rewritten = (selector, html) =>
  select(selector, parsePage(rewritePage(html, infos))).map((el) => el.attribs);
const images = (html) => rewritten('img', html);

describe('localPath', () => {
  it.each([
    ['/assets/a.jpg', '/assets/a.jpg'],
    ['https://shivamrana.me/assets/a.jpg', '/assets/a.jpg'],
    ['https://trigonaminima.github.io/assets/a.jpg', '/assets/a.jpg'],
    ['/assets/my%20photo.jpg?v=2#top', '/assets/my photo.jpg'],
  ])('should_resolve_%s_to_a_site_path', (src, expected) => {
    expect(localPath(src)).toBe(expected);
  });

  it.each(['https://example.com/a.jpg', '//example.com/a.jpg', 'data:image/png;base64,AA', '', undefined])(
    'should_ignore_%s',
    (src) => {
      expect(localPath(src)).toBeNull();
    },
  );

  it('should_reject_a_malformed_host_instead_of_skipping_it', () => {
    expect(() => localPath('https://shivamrana.meassets/a.png')).toThrow(/shivamrana\.meassets/);
  });
});

describe('targetWidths', () => {
  it('should_return_all_widths_for_a_large_image', () => {
    expect(targetWidths(4032, [480, 800, 1600])).toEqual([480, 800, 1600]);
  });

  it('should_end_with_the_natural_width_for_a_medium_image', () => {
    expect(targetWidths(1000, [480, 800, 1600])).toEqual([480, 800, 1000]);
  });

  it('should_return_only_the_natural_width_for_a_small_image', () => {
    expect(targetWidths(300, [480, 800, 1600])).toEqual([300]);
  });

  it('should_never_enlarge_and_always_increase', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10000 }), (natural) => {
        const widths = targetWidths(natural, [480, 800, 1600]);
        return widths.length > 0 && widths.every((w, i) => w <= natural && (i === 0 || w > widths[i - 1]));
      }),
    );
  });
});

describe('sizesFor', () => {
  it('should_use_the_displayed_width_outside_a_figure', () => {
    expect(sizesFor({ columns: 0, width: 300 })).toBe('(max-width: 360px) 100vw, 300px');
  });

  it('should_cap_at_the_content_width', () => {
    expect(sizesFor({ columns: 0, width: 4000 })).toBe('(max-width: 850px) 100vw, 790px');
  });

  it('should_use_the_full_column_for_a_single_figure', () => {
    expect(sizesFor({ columns: 1, width: 300 })).toBe('(max-width: 850px) 100vw, 790px');
  });

  it('should_use_a_third_of_the_column_for_three_images', () => {
    expect(sizesFor({ columns: 3, width: 4000 })).toBe('(max-width: 599px) 100vw, 264px');
  });
});

describe('collectImages', () => {
  it('should_list_images_and_mark_lightbox_links', () => {
    const html = page(
      '<img src="/assets/b.svg"><figure class="gallery-popup"><a href="/assets/a.jpg"><img src="/assets/a.jpg"></a></figure>',
    );
    expect(collectImages(html)).toEqual(new Map([['/assets/b.svg', { lightbox: false }], ['/assets/a.jpg', { lightbox: true }]]));
  });

  it('should_skip_images_inside_comments', () => {
    expect(collectImages(page('<!-- <img src="/assets/gone.png"> -->')).size).toBe(0);
  });
});

describe('rewritePage', () => {
  it('should_add_natural_dimensions', () => {
    expect(images(page('<img src="/assets/a.jpg">'))[0]).toMatchObject({ width: '1200', height: '600' });
  });

  it('should_keep_the_authored_width_and_scale_the_height', () => {
    expect(images(page('<img src="/assets/a.jpg" width="300">'))[0]).toMatchObject({ width: '300', height: '150' });
  });

  it('should_move_a_percentage_width_to_css', () => {
    const [img] = images(page('<img src="/assets/a.jpg" style="display:block" width="80%">'));
    expect(img).toMatchObject({ width: '1200', height: '600', style: 'display:block;width:80%' });
  });

  it('should_ignore_a_percentage_width_inside_a_figure', () => {
    const [img] = images(page('<figure><img src="/assets/a.jpg" width="80%"></figure>'));
    expect(img.style).toBeUndefined();
  });

  it('should_write_srcset_and_fallback_src', () => {
    expect(images(page('<img src="/assets/a.jpg">'))[0]).toMatchObject({
      src: '/assets/a-800.webp',
      srcset: '/assets/a-480.webp 480w, /assets/a-800.webp 800w, /assets/a-1200.webp 1200w',
    });
  });

  it.each([['half', '395px'], ['third', '264px'], ['', '790px']])('should_size_a_%s_figure_at_%s', (name, width) => {
    const [img] = images(page(`<figure class="${name}"><img src="/assets/a.jpg"></figure>`));
    expect(img.sizes).toMatch(new RegExp(` ${width}$`));
  });

  it('should_load_an_svg_from_this_build_and_not_from_the_live_host', () => {
    const [img] = images(page('<img src="https://shivamrana.me/assets/b.svg">'));
    expect(img.src).toBe('/assets/b.svg');
  });

  it('should_leave_the_source_of_an_svg_alone', () => {
    const [img] = images(page('<img src="/assets/b.svg">'));
    expect([img.src, img.srcset]).toEqual(['/assets/b.svg', undefined]);
  });

  it('should_load_the_first_image_eagerly', () => {
    const [first] = images(page('<img src="/assets/a.jpg" loading="lazy" decoding="async">'));
    expect([first.loading, first.fetchpriority, first.decoding]).toEqual(['eager', 'high', undefined]);
  });

  it('should_load_the_first_image_lazily_when_it_is_far_down_the_post', () => {
    const [first] = images(page(`<p>${'x'.repeat(config.images.eagerTextLimit + 1)}</p><img src="/assets/a.jpg">`));
    expect([first.loading, first.fetchpriority]).toEqual(['lazy', undefined]);
  });

  it('should_not_count_markup_and_styles_as_text_before_the_first_image', () => {
    const style = `<style>${'x'.repeat(config.images.eagerTextLimit + 1)}</style>`;
    expect(images(page(`${style}<img src="/assets/a.jpg">`))[0].loading).toBe('eager');
  });

  it('should_load_later_images_lazily', () => {
    const [, second] = images(page('<img src="/assets/a.jpg"><img src="/assets/a.jpg">'));
    expect([second.loading, second.decoding, second.fetchpriority]).toEqual(['lazy', 'async', undefined]);
  });

  it('should_give_the_lightbox_link_real_dimensions', () => {
    const html = page('<figure class="single-image-popup"><a href="/assets/a.jpg"><img src="/assets/a.jpg"></a></figure>');
    const [link] = rewritten('a', html);
    expect(link).toEqual({ href: '/assets/a-1200.webp', 'data-pswp-width': '1200', 'data-pswp-height': '600' });
  });

  it('should_leave_external_images_alone', () => {
    const html = page('<img src="https://example.com/x.png">');
    expect(rewritePage(html, infos)).toBe(html);
  });

  it('should_change_nothing_outside_the_edited_tags', () => {
    const before = "<p>a &amp; b &nbsp; <br/>\n<code>&lt;img&gt;</code></p>";
    const out = rewritePage(page(`${before}<img src="/assets/a.jpg">`), infos);
    expect(out).toContain(before);
  });

  it('should_keep_special_characters_in_attributes', () => {
    const [img] = images(page('<img src="/assets/a.jpg" alt="&quot;A&quot; &amp; B &lt; C">'));
    expect(img.alt).toBe('"A" & B < C');
  });

  it('should_give_the_same_page_when_it_runs_twice', () => {
    const tag = fc.constantFrom(
      '<img src="/assets/a.jpg">',
      '<img src="/assets/a.jpg" width="300">',
      '<img src="/assets/a.jpg" width="80%">',
      '<img src="/assets/b.svg" width="80%">',
      '<figure class="gallery-popup third"><a href="/assets/a.jpg"><img src="/assets/a.jpg"></a></figure>',
      '<p>text &amp; more</p>',
    );
    fc.assert(
      fc.property(fc.array(tag, { maxLength: 6 }), (tags) => {
        const once = rewritePage(page(tags.join('\n')), infos);
        return rewritePage(once, infos) === once;
      }),
    );
  });
});
