import { geoOrthographic } from 'd3-geo';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { rings, square } from '../helpers/geo.mjs';
import { loadGlobe, packed, TEST_SCALE } from '../helpers/globe.mjs';

const SIZE = 480;
const globe = loadGlobe();
const draw = (coordinates, lon, lat) => globe.paths(globe.prepare([packed(coordinates)], TEST_SCALE), lon, lat, SIZE)[0];
const fromMiddle = ([x, y]) => Math.hypot(x - SIZE / 2, y - SIZE / 2);

describe('globe drawing', () => {
  it('should_put_the_view_center_in_the_middle', () => {
    const [[first]] = rings(draw([[[[78, 20], [79, 20], [79, 21], [78, 20]]]], 78, 20));
    expect(first).toEqual([SIZE / 2, SIZE / 2]);
  });

  it('should_put_north_at_the_top', () => {
    const [[first]] = rings(draw([[[[0, 90], [1, 89], [2, 89], [0, 90]]]], 0, 0));
    expect(first).toEqual([SIZE / 2, 0]);
  });

  it('should_put_east_on_the_right', () => {
    const [[first]] = rings(draw([[[[90, 0], [89, 1], [89, -1], [90, 0]]]], 0, 0));
    expect(first).toEqual([SIZE, SIZE / 2]);
  });

  it('should_draw_nothing_for_a_country_on_the_far_side', () => {
    expect(draw([square(170, -5)], 0, 0)).toBe('');
  });

  it('should_draw_only_the_near_parts_of_a_country', () => {
    expect(rings(draw([square(-5, -5), square(170, -5)], 0, 0))).toHaveLength(1);
  });

  it('should_close_every_ring', () => {
    expect(draw([square(-5, -5)], 0, 0).endsWith('Z')).toBe(true);
  });

  it('should_keep_a_country_that_crosses_the_horizon_inside_the_disc', () => {
    const points = rings(draw([square(80, -5, 20)], 0, 0)).flat();
    expect(Math.max(...points.map(fromMiddle))).toBeLessThanOrEqual(SIZE / 2 + 0.1);
  });

  it('should_cut_a_country_at_the_horizon', () => {
    const [ring] = rings(draw([[[[80, 0], [100, 0], [100, 5], [80, 5], [80, 0]]]], 0, 0));
    expect(ring.filter((point) => Math.abs(fromMiddle(point) - SIZE / 2) < 0.1)).toHaveLength(2);
  });

  it('should_follow_the_rim_between_the_two_cuts', () => {
    expect(draw([[[[80, -30], [100, -30], [100, 30], [80, 30], [80, -30]]]], 0, 0)).toMatch(/A240,240 0 0,[01] /);
  });

  it('should_draw_a_ring_that_starts_on_the_far_side', () => {
    const [ring] = rings(draw([[[[100, 0], [100, 5], [80, 5], [80, 0], [100, 0]]]], 0, 0));
    expect(ring).toHaveLength(4);
  });

  // The build keeps a country that is smaller than the grid as one or two points.
  it('should_draw_a_country_of_one_point', () => {
    expect(globe.paths(globe.prepare([{ id: 'XX', polygons: [[[5, 5]]] }], 1), 0, 0, SIZE)[0]).toMatch(/^M[\d.,]+Z$/);
  });

  it('should_keep_one_entry_per_country_in_order', () => {
    const shapes = globe.prepare([packed([square(0, 0)]), packed([square(170, 0)]), packed([square(20, 0)])], TEST_SCALE);
    expect(globe.paths(shapes, 0, 0, SIZE).map((d) => d !== '')).toEqual([true, false, true]);
  });

  // d3-geo is the reference. The browser does not load it, because it is too slow to draw every frame.
  it('should_agree_with_d3_for_every_visible_point', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -180, max: 180, noNaN: true }),
        fc.double({ min: -60, max: 60, noNaN: true }),
        fc.double({ min: -60, max: 60, noNaN: true }),
        fc.double({ min: -60, max: 60, noNaN: true }),
        (lon, lat, east, north) => {
          const point = [lon + east, Math.max(-89, Math.min(89, lat + north))];
          const [[first]] = rings(draw([[[point, [point[0] + 1, point[1]], [point[0], point[1] + 1], point]]], lon, lat));
          const wanted = /** @type {[number, number]} */ (
            geoOrthographic().translate([SIZE / 2, SIZE / 2]).scale(SIZE / 2).rotate([-lon, -lat])(/** @type {[number, number]} */ (point))
          );
          return Math.abs(first[0] - wanted[0]) <= 0.06 && Math.abs(first[1] - wanted[1]) <= 0.06;
        },
      ),
    );
  });
});
