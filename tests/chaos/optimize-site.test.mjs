import { spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { optimizeSite } from '../../scripts/optimize-site.mjs';
import { makeSite, noise, page } from '../helpers/fixtures.mjs';

let site;
afterEach(() => site?.cleanup());

describe('optimizeSite under failure', () => {
  it('should_name_the_page_and_the_missing_image', async () => {
    site = await makeSite({ 'post/index.html': page('<img src="/assets/gone.png">') });
    await expect(optimizeSite(site)).rejects.toThrow(/post\/index\.html.*\/assets\/gone\.png/s);
  });

  it('should_name_a_corrupt_image', async () => {
    site = await makeSite({ 'index.html': page('<img src="/assets/bad.jpg">'), 'assets/bad.jpg': 'not an image' });
    await expect(optimizeSite(site)).rejects.toThrow(/\/assets\/bad\.jpg/);
  });

  it('should_leave_pages_unchanged_when_an_image_fails', async () => {
    const html = page('<img src="/assets/bad.jpg">');
    site = await makeSite({ 'index.html': html, 'assets/bad.jpg': 'not an image' });
    await optimizeSite(site).catch(() => {});
    expect(await site.read('index.html')).toBe(html);
  });

  it('should_recover_after_a_killed_run', async () => {
    const files = { 'index.html': page('') };
    let body = '';
    for (let i = 0; i < 6; i++) {
      files[`assets/${i}.jpg`] = await noise(2000, 1500).jpeg().toBuffer();
      body += `<img src="/assets/${i}.jpg">`;
    }
    files['index.html'] = page(body);
    site = await makeSite(files);

    const child = spawn(process.execPath, ['scripts/optimize-site.mjs', site.siteDir, site.cacheDir]);
    // Kill as soon as the first copy lands in the cache.
    while (child.exitCode === null && (await readdir(site.cacheDir).catch(() => [])).length === 0) {
      await new Promise((r) => setTimeout(r, 5));
    }
    child.kill('SIGKILL');
    await new Promise((r) => (child.exitCode !== null || child.signalCode ? r() : child.once('exit', r)));

    await optimizeSite(site);
    const recovered = await site.read('index.html');
    const clean = await makeSite(files);
    await optimizeSite(clean);
    const expected = await clean.read('index.html');
    await clean.cleanup();
    expect(recovered).toBe(expected);
  });
});
