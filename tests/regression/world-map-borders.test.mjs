import { readFileSync, statSync } from 'node:fs';
import { geoContains, geoEqualEarth, geoMercator } from 'd3-geo';
import { describe, expect, it } from 'vitest';
import { config } from '../../scripts/config.mjs';
import { pathCovers, rings } from '../helpers/geo.mjs';
import { globeFeatures } from '../helpers/globe.mjs';

// Golden checks on the committed map. They guard the border view and the ring direction.
const map = JSON.parse(readFileSync(config.map.outPath, 'utf8'));
const project = geoEqualEarth().scale(map.scale).translate(map.translate);
const owner = (lonLat) => map.countries.filter((c) => pathCovers(c.d, project(lonLat))).map((c) => c.id);

// The default Natural Earth data gives these places to other countries, or to none.
const CLAIMED = [
  ['Leh, Ladakh', [77.58, 34.15]],
  ['Gilgit', [74.31, 35.92]],
  ['Aksai Chin', [79.5, 35.2]],
  ['Itanagar, Arunachal Pradesh', [93.62, 27.1]],
];

describe('committed world map', () => {
  it.each(CLAIMED)('should_put_%s_inside_india', (_, lonLat) => {
    expect(owner(lonLat)).toEqual(['IN']);
  });

  it.each([
    ['BT', [90.4, 27.5]],
    ['AE', [54.4, 24.0]],
    ['GB', [-1.5, 52.5]],
  ])('should_have_a_shape_for_%s', (id, lonLat) => {
    expect(owner(lonLat)).toEqual([id]);
  });

  // A ring in the wrong direction makes d3-geo fill the whole globe.
  it('should_have_no_country_that_spans_the_whole_map', () => {
    const wide = map.countries.filter((c) => {
      const ys = rings(c.d).flat().map(([, y]) => y);
      return Math.max(...ys) - Math.min(...ys) > map.height * 0.9;
    });
    expect(wide.map((c) => c.id)).toEqual([]);
  });

  it('should_stay_inside_its_size_budget', () => {
    expect(statSync(config.map.outPath).size).toBeLessThanOrEqual(config.map.maxBytes);
  });

  it('should_show_antarctica', () => {
    expect(owner([0, -80])).toEqual(['AQ']);
  });

  it('should_have_unique_country_ids', () => {
    expect(new Set(map.countries.map((c) => c.id)).size).toBe(map.countries.length);
  });
});

describe('committed globe', () => {
  const globe = globeFeatures(JSON.parse(readFileSync(config.map.globe.outPath, 'utf8')));
  const ownerOnGlobe = (lonLat) => globe.filter((f) => geoContains(f, lonLat)).map((f) => f.id);

  it.each(CLAIMED)('should_put_%s_inside_india', (_, lonLat) => {
    expect(ownerOnGlobe(lonLat)).toEqual(['IN']);
  });

  it('should_have_the_countries_of_the_flat_map', () => {
    expect(globe.map((f) => f.id)).toEqual(map.countries.map((c) => c.id));
  });

  it('should_stay_inside_its_size_budget', () => {
    expect(statSync(config.map.globe.outPath).size).toBeLessThanOrEqual(config.map.globe.maxBytes);
  });

  // A ring in the wrong direction covers the rest of the sphere.
  it('should_have_no_country_that_covers_the_far_side_of_the_earth', () => {
    expect(ownerOnGlobe([-150, 0])).toEqual([]);
  });
});

describe('committed state maps', () => {
  const load = (code) => JSON.parse(readFileSync(`${config.map.states.outDir}/${code}.json`, 'utf8'));
  const india = load('IN');
  const place = geoMercator().scale(india.scale).translate(india.translate);
  const stateAt = (lonLat) => india.states.filter((s) => pathCovers(s.d, place(lonLat))).map((s) => s.id);

  // The state data has de facto borders. The build merges the claimed areas into these states.
  it.each([
    ['Leh', [77.58, 34.15], 'IN-LA'],
    ['Gilgit', [74.31, 35.92], 'IN-LA'],
    ['Aksai Chin', [79.5, 35.2], 'IN-LA'],
    ['Srinagar', [74.8, 34.08], 'IN-JK'],
    ['Muzaffarabad', [73.47, 34.37], 'IN-JK'],
    ['Itanagar', [93.62, 27.1], 'IN-AR'],
    ['Hyderabad', [78.47, 17.38], 'IN-TG'],
  ])('should_put_%s_in_its_state', (_, lonLat, id) => {
    expect(stateAt(lonLat)).toEqual([id]);
  });

  it.each([
    ['IN', 36],
    ['BT', 20],
    ['AE', 7],
    ['GB', 4],
  ])('should_have_every_state_of_%s', (code, count) => {
    expect(load(code).states).toHaveLength(count);
  });

  it('should_name_every_state', () => {
    const unnamed = ['IN', 'BT', 'AE', 'GB'].flatMap((code) => load(code).states.filter((s) => !s.name || !s.d));
    expect(unnamed).toEqual([]);
  });
});
