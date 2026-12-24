import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

/** Noise compresses badly, so the WebP copies are always smaller than the source. */
export function noise(width, height) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: '#888',
      noise: { type: 'gaussian', mean: 128, sigma: 40 },
    },
  });
}

export async function animatedGif(width, height, frames = 3) {
  const raw = await Promise.all(
    Array.from({ length: frames }, () => noise(width, height).png().toBuffer()),
  );
  return sharp(raw, { join: { animated: true } }).gif().toBuffer();
}

/** Build a throwaway site. `files` maps a site path to text or a Buffer. */
export async function makeSite(files) {
  const root = await mkdtemp(path.join(tmpdir(), 'blog-site-'));
  const siteDir = path.join(root, '_site');
  for (const [name, body] of Object.entries(files)) {
    const file = path.join(siteDir, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, body);
  }
  return {
    siteDir,
    cacheDir: path.join(root, 'cache'),
    read: (name) => readFile(path.join(siteDir, name), 'utf8'),
    list: async (dir) => (await readdir(path.join(siteDir, dir))).sort(),
    cleanup: () => rm(root, { recursive: true, force: true }),
  };
}

export const page = (body) =>
  `<!DOCTYPE html>\n<html><head></head><body><article class="post-content">${body}</article></body></html>\n`;

/** The URLs of a `srcset` attribute. */
export const srcsetUrls = (srcset = '') => srcset.split(', ').filter(Boolean).map((candidate) => candidate.split(' ')[0]);
