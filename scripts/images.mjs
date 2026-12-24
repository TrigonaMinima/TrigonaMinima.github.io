// Make WebP copies of one image, with a cache keyed by content and settings.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { config } from './config.mjs';
import { targetWidths } from './markup.mjs';

const { images } = config;
const CSS_DPI = 96;
const SHARP_DPI = 72;

/** @param {string} file */
const sizeOf = (file) => stat(file).then((s) => s.size, () => null);

/**
 * Write through a temporary file, so a killed run never leaves half a file behind.
 * @param {string} file
 * @param {string | Buffer} body
 */
export async function writeAtomic(file, body) {
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, body);
  await rename(temporary, file);
}

/**
 * @param {string} sitePath for example /assets/a.jpg
 * @param {{ lightbox: boolean }} use
 * @param {{ siteDir: string, cacheDir: string }} dirs
 * @returns {Promise<{ info: import('./markup.mjs').ImageInfo, encoded: number }>}
 */
export async function processImage(sitePath, { lightbox }, { siteDir, cacheDir }) {
  const source = await readFile(path.join(siteDir, sitePath));
  const animated = path.extname(sitePath).toLowerCase() === '.gif';
  // The repo owns these files, and long GIFs exceed the default pixel limit.
  const options = { animated, limitInputPixels: false };
  const meta = await sharp(source, options).metadata();
  if (meta.format === 'svg') {
    // Browsers use 96 dpi for units such as pt. Sharp uses 72, and it scales the whole image by the density.
    const { width: w, height: h } = await sharp(source, { density: CSS_DPI }).metadata();
    const size = { url: encodeURI(sitePath), width: Math.round((w * SHARP_DPI) / CSS_DPI), height: Math.round((h * SHARP_DPI) / CSS_DPI) };
    return { info: { ...size, variants: [], full: size }, encoded: 0 };
  }

  const width = meta.autoOrient.width;
  const height = meta.pageHeight ?? meta.autoOrient.height;
  const original = { url: encodeURI(sitePath), width, height };

  const isPhoto = meta.format === 'jpeg';
  const quality = animated ? images.quality.animated : isPhoto ? images.quality.photo : images.quality.graphic;
  const { dir, name } = path.parse(sitePath);
  const sourceHash = createHash('sha256').update(source);
  let encoded = 0;

  /** @param {number} target */
  const copyAt = async (target) => {
    const key = sourceHash.copy().update(`${target}:${quality}:${sharp.versions.sharp}`).digest('hex').slice(0, 10);
    const fileName = `${name}-${key}-${target}.webp`;
    const cached = path.join(cacheDir, fileName);
    let bytes = await sizeOf(cached);
    if (bytes === null) {
      const body = await sharp(source, options).autoOrient().resize({ width: target }).webp({ quality }).toBuffer();
      await writeAtomic(cached, body);
      bytes = body.length;
      encoded += 1;
    }
    if (bytes >= source.length) return null;
    await copyFile(cached, path.join(siteDir, dir, fileName));
    return { url: encodeURI(`${dir === '/' ? '' : dir}/${fileName}`), width: target };
  };

  await mkdir(cacheDir, { recursive: true });
  const widths = targetWidths(width, animated ? images.animatedWidths : images.widths);
  const copies = await Promise.all(widths.map(copyAt));
  const variants = copies.filter((c) => c !== null);
  // The largest copy was not smaller, so the original takes its place.
  if (variants.length > 0 && copies.at(-1) === null && widths.at(-1) === width) variants.push({ url: original.url, width });

  let full = original;
  if (lightbox) {
    const target = Math.min(width, images.lightboxWidth);
    const made = widths.indexOf(target);
    const copy = made >= 0 ? copies[made] : await copyAt(target);
    if (copy) full = { url: copy.url, width: target, height: Math.round((target * height) / width) };
  }
  return { info: { ...original, variants, full }, encoded };
}
