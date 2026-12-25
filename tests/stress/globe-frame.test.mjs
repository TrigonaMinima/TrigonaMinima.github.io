import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { config } from '../../scripts/config.mjs';
import { loadGlobe } from '../helpers/globe.mjs';

// The globe draws every country again on each frame. This times the browser script on the real data.
describe('globe redraw', () => {
  const globe = loadGlobe();
  const world = JSON.parse(readFileSync(config.map.globe.outPath, 'utf8'));
  const shapes = globe.prepare(world.countries, world.scale);
  const frame = (/** @type {number} */ lon) => {
    const start = performance.now();
    globe.paths(shapes, lon, 20, 480);
    return performance.now() - start;
  };

  it('should_draw_one_frame_inside_the_budget', () => {
    for (let lon = 0; lon < 60; lon += 6) frame(lon); // warm up
    const times = Array.from({ length: 120 }, (_, i) => frame(i * 3)).sort((a, b) => a - b);
    // The median, because the slowest frames on a busy machine time the machine and not the code.
    expect(times[times.length / 2]).toBeLessThan(config.map.globe.frameBudgetMs);
  });
});
