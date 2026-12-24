// Find elements in HTML. Built on the parsers directly, because cheerio 1.2 needs versions with known vulnerabilities.
import { parse, parseFragment } from 'parse5';
import { adapter } from 'parse5-htmlparser2-tree-adapter';
import { selectAll } from 'css-select';

export { is as matches } from 'css-select';
export { removeElement, textContent } from 'domutils';

/**
 * @typedef {import('domhandler').Element} Element
 * @typedef {import('domhandler').ParentNode} ParentNode
 */

// Without scripting, the parser also reads the markup inside <noscript>.
const options = { treeAdapter: adapter, sourceCodeLocationInfo: true, scriptingEnabled: false };

/** @param {string} html */
export const parsePage = (html) => parse(html, options);

/** @param {string} html */
export const parsePart = (html) => parseFragment(html, options);

/**
 * The matching elements, in document order.
 * @param {string} selector
 * @param {ParentNode} root
 * @returns {Element[]}
 */
export const select = (selector, root) => selectAll(selector, root);
