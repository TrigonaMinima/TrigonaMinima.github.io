// Pure HTML work: find the images of a page, and rewrite their tags.
import { config } from './config.mjs';
import { matches, parsePage, parsePart, removeElement, select, textContent } from './dom.mjs';

/**
 * @typedef {{ url: string, width: number }} Variant
 * @typedef {{ url: string, width: number, height: number, variants: Variant[], full: { url: string, width: number, height: number } }} ImageInfo
 * @typedef {{ start: number, end: number, text: string }} Edit
 */

// Tags that an earlier run did not rewrite yet.
const PENDING_LINK = ':is(.gallery-popup, .single-image-popup) > a[href]:not([data-pswp-width])';
const PENDING_IMAGE = 'img:not([srcset])';
const { contentWidth, pagePadding, columnBreakpoint } = config.layout;

/**
 * The file path of an image on this site, or null for any other source.
 * @param {string | undefined} src
 */
export function localPath(src) {
  if (!src) return null;
  const origin = config.siteOrigins.find((o) => src.startsWith(o));
  const rest = origin ? src.slice(origin.length) : src;
  // `{{ site.url }}assets/x.png` has no slash, so the browser asks a host that does not exist.
  if (origin && !rest.startsWith('/')) throw new Error(`Malformed image URL: ${src}`);
  if (!rest.startsWith('/') || rest.startsWith('//')) return null;
  return decodeURI(rest.replace(/[?#].*$/, ''));
}

/**
 * The widths to create. Never wider than the image, and always up to its natural width.
 * @param {number} natural
 * @param {number[]} widths
 */
export function targetWidths(natural, widths) {
  const top = Math.min(natural, Math.max(...widths));
  return [...widths.filter((w) => w < top), top];
}

/**
 * The `sizes` attribute. `columns` is 0 outside a figure, because a figure stretches its images.
 * @param {{ columns: number, width: number }} box
 */
export function sizesFor({ columns, width }) {
  if (columns > 1) {
    return `(max-width: ${columnBreakpoint - 1}px) 100vw, ${Math.ceil(contentWidth / columns)}px`;
  }
  const shown = columns === 1 ? contentWidth : Math.min(width, contentWidth);
  return `(max-width: ${shown + pagePadding}px) 100vw, ${shown}px`;
}

/**
 * The local images of a page that are not optimized yet.
 * @param {string} html
 * @returns {Map<string, { lightbox: boolean }>}
 */
export function collectImages(html) {
  const root = parsePage(html);
  /** @type {Map<string, { lightbox: boolean }>} */
  const found = new Map();
  for (const el of select(PENDING_IMAGE, root)) {
    const file = localPath(el.attribs.src);
    if (file && !found.has(file)) found.set(file, { lightbox: false });
  }
  for (const el of select(PENDING_LINK, root)) {
    const file = localPath(el.attribs.href);
    if (file) found.set(file, { lightbox: true });
  }
  return found;
}

/** @param {string} value */
const escape = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * @param {string} name
 * @param {Record<string, string>} attribs
 */
const openTag = (name, attribs) =>
  `<${name}${Object.entries(attribs).map(([key, value]) => ` ${key}="${escape(value)}"`).join('')}>`;

/**
 * @param {Record<string, string>} attribs
 * @param {ImageInfo} info
 * @param {number} columns
 */
function sizeImage(attribs, info, columns) {
  const authored = attribs.width ?? '';
  let width = info.width;
  if (authored.endsWith('%')) {
    // Only pixel attributes reserve space, so a percentage moves to CSS.
    // In a figure, the stylesheet already overrides it.
    if (columns === 0) {
      attribs.style = [attribs.style?.replace(/;\s*$/, ''), `width:${authored}`].filter(Boolean).join(';');
    }
  } else if (parseInt(authored, 10) > 0) {
    width = parseInt(authored, 10);
  }
  attribs.width = String(width);
  attribs.height = String(Math.round((width * info.height) / info.width));

  // Always from this build, also when the post names the live host.
  attribs.src = info.url;
  if (info.variants.length === 0) return;
  const fallback = info.variants.findLast((v) => v.width <= config.images.fallbackWidth) ?? info.variants[0];
  attribs.src = fallback.url;
  attribs.srcset = info.variants.map((v) => `${v.url} ${v.width}w`).join(', ');
  attribs.sizes = sizesFor({ columns, width });
}

/**
 * How many images share a row. 0 outside a figure.
 * @param {import('./dom.mjs').Element} image
 */
function columnsOf(image) {
  if (!matches(image, 'figure *')) return 0;
  if (matches(image, 'figure.third *')) return 3;
  return matches(image, 'figure.half *') ? 2 : 1;
}

/**
 * The first image of the post, if it is near the top. It is then likely the largest element on the first screen.
 * @param {import('./dom.mjs').ParentNode} root
 * @param {string} html
 */
function earlyImage(root, html) {
  const [image] = select('.post-content img', root);
  const [post] = select('.post-content:has(img)', root);
  const at = post?.sourceCodeLocation;
  const start = at && 'startTag' in at ? at.startTag?.endOffset : undefined;
  const end = image?.sourceCodeLocation?.startOffset;
  if (start === undefined || end === undefined) return undefined;
  const before = parsePart(html.slice(start, end));
  select('style, script', before).forEach(removeElement);
  const text = textContent(before).replace(/\s+/g, ' ').trim();
  return text.length <= config.images.eagerTextLimit ? image : undefined;
}

/**
 * Rewrite only the image tags and the lightbox links. All other bytes stay the same.
 * @param {string} html
 * @param {Map<string, ImageInfo>} infos
 */
export function rewritePage(html, infos) {
  const root = parsePage(html);
  /** @type {Edit[]} */
  const edits = [];

  const early = earlyImage(root, html);
  for (const el of select(PENDING_IMAGE, root)) {
    const file = localPath(el.attribs.src);
    const info = file && infos.get(file);
    if (!info) continue;
    const attribs = { ...el.attribs };
    sizeImage(attribs, info, columnsOf(el));

    delete attribs.loading;
    delete attribs.decoding;
    delete attribs.fetchpriority;
    Object.assign(
      attribs,
      el === early ? { loading: 'eager', fetchpriority: 'high' } : { loading: 'lazy', decoding: 'async' },
    );
    const at = el.sourceCodeLocation;
    if (at) edits.push({ start: at.startOffset, end: at.endOffset, text: openTag('img', attribs) });
  }

  for (const el of select(PENDING_LINK, root)) {
    const file = localPath(el.attribs.href);
    const info = file && infos.get(file);
    const at = el.sourceCodeLocation?.startTag;
    if (!info || !at) continue;
    const { url, width, height } = info.full;
    const attribs = { ...el.attribs, href: url, 'data-pswp-width': String(width), 'data-pswp-height': String(height) };
    edits.push({ start: at.startOffset, end: at.endOffset, text: openTag('a', attribs) });
  }

  // From the end, so that earlier offsets stay correct.
  return edits
    .sort((a, b) => b.start - a.start)
    .reduce((out, { start, end, text }) => out.slice(0, start) + text + out.slice(end), html);
}
