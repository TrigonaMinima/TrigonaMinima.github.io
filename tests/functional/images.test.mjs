import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { optimizeSite } from '../../scripts/optimize-site.mjs';
import { parsePage, select } from '../../scripts/dom.mjs';
import { animatedGif, makeSite, noise, page, srcsetUrls } from '../helpers/fixtures.mjs';

let site;
afterEach(() => site?.cleanup());

const firstImage = async (name = 'index.html') => select('img', parsePage(await site.read(name)))[0].attribs;
const fileAt = (url) => path.join(site.siteDir, decodeURI(url));

describe('optimizeSite', () => {
  it('should_create_a_webp_copy_at_each_width', async () => {
    site = await makeSite({
      'index.html': page('<img src="/assets/a.jpg">'),
      'assets/a.jpg': await noise(2400, 1200).jpeg().toBuffer(),
    });
    await optimizeSite(site);
    const urls = srcsetUrls((await firstImage()).srcset);
    const metas = await Promise.all(urls.map((u) => sharp(fileAt(u)).metadata()));
    expect(metas.map((m) => [m.format, m.width])).toEqual([['webp', 480], ['webp', 800], ['webp', 1600]]);
  });

  it('should_apply_exif_rotation', async () => {
    site = await makeSite({
      'index.html': page('<img src="/assets/a.jpg">'),
      'assets/a.jpg': await noise(600, 300).jpeg({ quality: 100 }).withMetadata({ orientation: 6 }).toBuffer(),
    });
    await optimizeSite(site);
    const img = await firstImage();
    const meta = await sharp(fileAt(img.src)).metadata();
    expect([img.width, img.height, meta.width, meta.height]).toEqual(['300', '600', 300, 600]);
  });

  it('should_keep_every_frame_of_a_gif', async () => {
    site = await makeSite({ 'index.html': page('<img src="/assets/a.gif">'), 'assets/a.gif': await animatedGif(200, 100, 3) });
    await optimizeSite(site);
    const img = await firstImage();
    const meta = await sharp(fileAt(img.src), { animated: true }).metadata();
    expect([meta.format, meta.pages, img.width, img.height]).toEqual(['webp', 3, '200', '100']);
  });

  it('should_keep_the_original_when_webp_is_not_smaller', async () => {
    const tiny = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#000' } }).webp({ quality: 1 }).toBuffer();
    site = await makeSite({ 'index.html': page('<img src="/assets/a.webp">'), 'assets/a.webp': tiny });
    await optimizeSite(site);
    expect((await firstImage()).src).toBe('/assets/a.webp');
  });

  it('should_offer_the_original_as_the_largest_size_when_only_its_copy_is_not_smaller', async () => {
    site = await makeSite({
      'index.html': page('<img src="/assets/a.jpg">'),
      'assets/a.jpg': await noise(900, 900).jpeg({ quality: 50 }).toBuffer(),
    });
    await optimizeSite(site);
    expect((await firstImage()).srcset).toMatch(/-480\.webp 480w.*, \/assets\/a\.jpg 900w$/);
  });

  it('should_reject_a_malformed_site_url_and_name_the_page', async () => {
    site = await makeSite({ 'old/index.html': page('<img src="https://shivamrana.meassets/a.png">') });
    await expect(optimizeSite(site)).rejects.toThrow(/^old\/index\.html: Malformed image URL/);
  });

  it('should_exit_with_an_error_code_when_an_image_is_missing', async () => {
    site = await makeSite({ 'index.html': page('<img src="/assets/gone.png">') });
    const run = promisify(execFile)(process.execPath, ['scripts/optimize-site.mjs', site.siteDir, site.cacheDir]);
    await expect(run).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('/assets/gone.png') });
  });

  it('should_report_every_bad_image_at_once', async () => {
    site = await makeSite({ 'index.html': page('<img src="/assets/x.png"><img src="/assets/y.png">') });
    await expect(optimizeSite(site)).rejects.toThrow(/Cannot optimize 2 image.*x\.png.*y\.png/s);
  });

  it('should_not_touch_svg_files', async () => {
    site = await makeSite({
      'index.html': page('<img src="/assets/a.svg">'),
      'assets/a.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20" viewBox="0 0 40 20"/>',
    });
    await optimizeSite(site);
    expect(await site.list('assets')).toEqual(['a.svg']);
  });

  // Matplotlib and Graphviz write points. Browsers draw 1pt as 4/3 px, so 460pt is 613.3 px. Sharp rounds up.
  it.each([['460pt', '318pt', ['614', '424']], ['360', '300', ['360', '300']]])('should_size_a_%s_by_%s_svg_in_css_pixels', async (width, height, expected) => {
    site = await makeSite({
      'index.html': page('<img src="/assets/a.svg">'),
      'assets/a.svg': `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${parseInt(width, 10)} ${parseInt(height, 10)}"/>`,
    });
    await optimizeSite(site);
    const img = await firstImage();
    expect([img.width, img.height]).toEqual(expected);
  });

  it('should_handle_spaces_in_file_names', async () => {
    site = await makeSite({
      'index.html': page('<img src="/assets/my%20photo.jpg">'),
      'assets/my photo.jpg': await noise(300, 300).jpeg().toBuffer(),
    });
    await optimizeSite(site);
    const { src } = await firstImage();
    expect([src.includes(' '), (await sharp(fileAt(src)).metadata()).width]).toEqual([false, 300]);
  });

  it('should_strip_location_metadata_from_copies', async () => {
    site = await makeSite({
      'index.html': page('<img src="/assets/a.jpg">'),
      'assets/a.jpg': await noise(300, 300).withExif({ IFD3: { GPSLatitude: '12/1 58/1 0/1' } }).jpeg({ quality: 100 }).toBuffer(),
    });
    await optimizeSite(site);
    expect((await sharp(fileAt((await firstImage()).src)).metadata()).exif).toBeUndefined();
  });

  it('should_reuse_the_cache_on_a_second_build', async () => {
    const files = { 'index.html': page('<img src="/assets/a.jpg">'), 'assets/a.jpg': await noise(900, 900).jpeg().toBuffer() };
    site = await makeSite(files);
    const first = await optimizeSite(site);
    const second = await makeSite(files);
    const again = await optimizeSite({ siteDir: second.siteDir, cacheDir: site.cacheDir });
    await second.cleanup();
    expect([first.encoded > 0, again.encoded]).toEqual([true, 0]);
  });
});
