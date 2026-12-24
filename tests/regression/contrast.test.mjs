import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { config } from '../../scripts/config.mjs';

const scss = readFileSync('_sass/_variables.scss', 'utf8');
const block = (selector) => scss.slice(scss.indexOf(selector)).split('}')[0];
const themes = { light: block(':root {'), dark: block('html[data-theme="dark"] {') };
const color = (theme, name) => themes[theme].match(new RegExp(`--${name}:\\s*(#[0-9a-f]{3,6})`, 'i'))[1];

function luminance(hex) {
  const full = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, '$&$&') : hex;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// PageSpeed, 2026-12-25: three light-theme text colors were below 4.5:1.
describe.each(['light', 'dark'])('%s theme text', (theme) => {
  const pairs = ['text-color', 'brand-color', 'grey-color', 'muted-text-color'].flatMap((text) =>
    ['background-color', 'table-row-odd'].map((bg) => [text, bg]),
  );
  // Links around inline code, for example [`Card`](...).
  pairs.push(['brand-color', 'grey-color-light']);
  it.each(pairs)('should_be_readable_%s_on_%s', (text, bg) => {
    expect(ratio(color(theme, text), color(theme, bg))).toBeGreaterThanOrEqual(config.contrast.minimum);
  });
});
