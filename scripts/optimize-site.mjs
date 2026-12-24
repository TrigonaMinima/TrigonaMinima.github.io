// Run after `jekyll build`. Usage: node scripts/optimize-site.mjs [siteDir] [cacheDir]
import { glob, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from './config.mjs';
import { processImage, writeAtomic } from './images.mjs';
import { collectImages, rewritePage } from './markup.mjs';

/**
 * @param {{ siteDir: string, cacheDir: string }} dirs
 * @returns {Promise<{ pages: number, images: number, encoded: number }>}
 */
export async function optimizeSite({ siteDir, cacheDir }) {
  /** @type {{ file: string, html: string }[]} */
  const pages = [];
  /** @type {Map<string, { lightbox: boolean, usedBy: string }>} */
  const uses = new Map();
  for await (const name of glob('**/*.html', { cwd: siteDir })) {
    const file = path.join(siteDir, name);
    const html = await readFile(file, 'utf8');
    let found;
    try {
      found = collectImages(html);
    } catch (cause) {
      throw new Error(`${name}: ${/** @type {Error} */ (cause).message}`, { cause });
    }
    if (found.size === 0) continue;
    pages.push({ file, html });
    for (const [image, { lightbox }] of found) {
      const seen = uses.get(image);
      uses.set(image, { lightbox: lightbox || Boolean(seen?.lightbox), usedBy: seen?.usedBy ?? name });
    }
  }

  /** @type {Map<string, import('./markup.mjs').ImageInfo>} */
  const infos = new Map();
  /** @type {string[]} */
  const errors = [];
  let encoded = 0;
  const queue = [...uses];
  const worker = async () => {
    for (let next = queue.pop(); next; next = queue.pop()) {
      const [image, use] = next;
      try {
        const result = await processImage(image, use, { siteDir, cacheDir });
        infos.set(image, result.info);
        encoded += result.encoded;
      } catch (cause) {
        errors.push(`${use.usedBy}: ${image}: ${/** @type {Error} */ (cause).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: config.images.concurrency }, worker));
  // Report every bad image at once, before any page changes.
  if (errors.length > 0) throw new Error(`Cannot optimize ${errors.length} image(s):\n${errors.sort().join('\n')}`);

  await Promise.all(pages.map(({ file, html }) => writeAtomic(file, rewritePage(html, infos))));
  return { pages: pages.length, images: infos.size, encoded };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [siteDir = config.siteDir, cacheDir = config.cacheDir] = process.argv.slice(2);
  try {
    const { pages, images, encoded } = await optimizeSite({ siteDir, cacheDir });
    console.log(`Optimized ${images} images on ${pages} pages (${encoded} new copies).`);
  } catch (error) {
    console.error(/** @type {Error} */ (error).message);
    process.exitCode = 1;
  }
}
