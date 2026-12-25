import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { config } from '../../scripts/config.mjs';

const read = (file) => readFileSync(file, 'utf8');
const pixels = (file, pattern) => Number(read(file).match(pattern)[1]);

// The site serves these files from the repo, so a package update must also update them.
describe('vendored PhotoSwipe', () => {
  it.each([
    ['js/photoswipe/photoswipe.esm.min.js', 'photoswipe.esm.min.js'],
    ['js/photoswipe/photoswipe-lightbox.esm.min.js', 'photoswipe-lightbox.esm.min.js'],
    ['_sass/_photoswipe.scss', 'photoswipe.css'],
  ])('should_match_the_package_%s', (copy, original) => {
    expect(read(copy) === read(`node_modules/photoswipe/dist/${original}`)).toBe(true);
  });
});

// `sizes` is wrong without any error when these numbers differ from the stylesheet.
describe('layout numbers', () => {
  const unit = pixels('_sass/_variables.scss', /\$spacing-unit:\s*(\d+)px/);

  it('should_match_the_page_padding', () => {
    expect(config.layout.pagePadding).toBe(2 * unit);
  });

  it('should_match_the_content_width', () => {
    const outer = pixels('_sass/_base.scss', /\.wrapper \{\s*max-width: -webkit-calc\((\d+)px/);
    expect(config.layout.contentWidth).toBe(outer - 2 * unit);
  });

  // The globe script picks the view at the width where the styles hold the globe box.
  it('should_use_the_phone_breakpoint_in_the_globe_script', () => {
    const phone = pixels('_sass/_variables.scss', /\$on-palm:\s*(\d+)px/);
    expect(pixels(config.map.globe.script, /SMALL = "\(max-width: (\d+)px\)"/)).toBe(phone);
  });

  it('should_match_the_column_breakpoint', () => {
    expect(config.layout.columnBreakpoint).toBe(pixels('_sass/_variables.scss', /\$small:\s*(\d+)px/));
  });
});
